import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { format, translate, type TranslationKey } from '../src/i18n';
import { useIsOnline } from '../src/lib/api';
import { AiApiError, requestFeedback } from '../src/features/ai/aiApi';
import type { AiQuota, StructuredFeedback } from '../src/features/ai/types';
import { FeedbackCard } from '../src/features/ai/FeedbackCard';
import { WRITING_PROMPTS } from '../src/features/writing/prompts';

/**
 * Writing practice: pick a starter prompt, write, and get structured
 * feedback via POST /ai/feedback (mode writing-analysis). Unconfigured /
 * quota / offline states are honest banners — no fake feedback.
 */
export default function WritingScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const placementLevel = useAppStore((s) => s.placementLevel);
  const online = useIsOnline();
  const t = (key: TranslationKey) => translate(locale, key);

  const [promptId, setPromptId] = useState(WRITING_PROMPTS[0].id);
  const prompt = WRITING_PROMPTS.find((p) => p.id === promptId) ?? WRITING_PROMPTS[0];
  const [text, setText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<StructuredFeedback | null>(null);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  const analyze = async () => {
    if (!text.trim() || analyzing) return;
    setAnalyzing(true);
    setNotice(null);
    setNeedsAuth(false);
    setFeedback(null);
    try {
      const res = await requestFeedback({
        mode: 'writing-analysis',
        text: text.trim(),
        level: placementLevel ?? prompt.level,
        tutorId: 'writing-assistant',
      });
      setFeedback(res.feedback);
      setQuota(res.usage.quota);
    } catch (err) {
      if (err instanceof AiApiError) {
        if (err.kind === 'not-configured') setNotice(t('writing.notConfigured'));
        else if (err.kind === 'offline') setNotice(t('writing.offline'));
        else if (err.kind === 'quota') {
          setNotice(format(t('writing.quotaReached'), { resetAt: quota?.resetAt ?? '—' }));
        } else if (err.kind === 'premium') setNotice(t('ai.premiumLocked'));
        else if (err.kind === 'auth') {
          setNotice(t('writing.signInRequired'));
          setNeedsAuth(true);
        } else setNotice(t('writing.error'));
      } else {
        setNotice(t('writing.error'));
      }
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <Screen title={t('writing.title')} subtitle={t('writing.subtitle')}>
      {online === false ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {t('writing.offline')}
          </Text>
        </Card>
      ) : null}
      {notice ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {notice}
          </Text>
          {needsAuth ? (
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

      <Text style={[styles.section, { color: theme.text }]}>{t('writing.prompt')}</Text>
      <View style={styles.row}>
        {WRITING_PROMPTS.map((p, i) => (
          <Button
            key={p.id}
            label={`${p.level} · ${i + 1}`}
            variant={p.id === promptId ? 'primary' : 'secondary'}
            onPress={() => {
              setPromptId(p.id);
              setFeedback(null);
            }}
          />
        ))}
      </View>
      <Card>
        <Text style={{ color: theme.text, textAlign: 'auto' }}>{prompt.prompt}</Text>
        {locale === 'fa' ? (
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{prompt.promptFa}</Text>
        ) : null}
      </Card>

      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={t('writing.placeholder')}
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={t('writing.placeholder')}
        multiline
        textAlignVertical="top"
        style={[
          styles.input,
          { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface },
        ]}
      />
      <Text style={[styles.note, { color: theme.textMuted }]}>
        {format(t('writing.wordCount'), { count: wordCount })}
      </Text>
      <Button
        label={analyzing ? t('writing.analyzing') : t('writing.analyze')}
        loading={analyzing}
        disabled={text.trim().length === 0 || online === false}
        onPress={() => void analyze()}
      />

      {feedback ? <FeedbackCard feedback={feedback} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  note: { fontSize: typography.sizes.caption, textAlign: 'auto' },
  input: {
    borderWidth: 1, borderRadius: radius.md, minHeight: 160,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: typography.sizes.body, textAlign: 'auto',
  },
});
