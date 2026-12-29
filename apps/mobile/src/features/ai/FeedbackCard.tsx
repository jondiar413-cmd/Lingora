import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar } from '../../components';
import { useTheme } from '../../theme/useTheme';
import { useAppStore } from '../../store/useAppStore';
import { format, translate, type TranslationKey } from '../../i18n';
import { shapeFeedback } from './feedback';
import type { StructuredFeedback } from './types';
import { speak } from '../speech/tts';

/**
 * Renders StructuredFeedback (score, corrected/natural text, strengths,
 * issues, vocabulary with on-device TTS, next steps). Renders nothing when
 * the payload carries no usable content.
 */
export function FeedbackCard({ feedback }: { feedback: StructuredFeedback | null }) {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);
  const sections = shapeFeedback(feedback);
  if (!sections.hasContent) return null;

  const heading = (key: TranslationKey) => (
    <Text style={[styles.heading, { color: theme.text }]}>{t(key)}</Text>
  );
  const body = (text: string, muted = false) => (
    <Text style={{ color: muted ? theme.textMuted : theme.text, textAlign: 'auto' }}>{text}</Text>
  );

  return (
    <Card>
      {heading('ai.feedback.summary')}
      {sections.score !== null ? (
        <View style={styles.gap}>
          {body(format(t('ai.feedback.score'), { score: sections.score }))}
          <ProgressBar value={sections.score / 100} accessibilityLabel={t('common.score')} />
        </View>
      ) : null}
      {sections.summary ? body(sections.summary) : null}
      {sections.correctedText ? (
        <View style={styles.gap}>
          {heading('ai.feedback.corrected')}
          {body(sections.correctedText)}
          <Button
            label={t('common.listen')}
            variant="ghost"
            onPress={() => speak(sections.correctedText ?? '')}
          />
        </View>
      ) : null}
      {sections.naturalAlternative ? (
        <View style={styles.gap}>
          {heading('ai.feedback.natural')}
          {body(sections.naturalAlternative)}
          <Button
            label={t('common.listen')}
            variant="ghost"
            onPress={() => speak(sections.naturalAlternative ?? '')}
          />
        </View>
      ) : null}
      {sections.strengths.length ? (
        <View style={styles.gap}>
          {heading('ai.feedback.strengths')}
          {sections.strengths.map((s, i) => (
            <Text key={i} style={{ color: theme.text, textAlign: 'auto' }}>• {s}</Text>
          ))}
        </View>
      ) : null}
      {sections.issues.length ? (
        <View style={styles.gap}>
          {heading('ai.feedback.issues')}
          {sections.issues.map((issue, i) => (
            <View key={i} style={styles.gap}>
              {body(`${issue.type}: ${issue.original} → ${issue.suggestion}`)}
              {issue.explanation ? body(issue.explanation, true) : null}
            </View>
          ))}
        </View>
      ) : null}
      {sections.vocabulary.length ? (
        <View style={styles.gap}>
          {heading('ai.feedback.vocabulary')}
          {sections.vocabulary.map((v, i) => (
            <View key={i} style={styles.gap}>
              {body(v.meaning ? `${v.word} — ${v.meaning}` : v.word)}
              {v.example ? body(`“${v.example}”`, true) : null}
              <Button label={t('common.listen')} variant="ghost" onPress={() => speak(v.word)} />
            </View>
          ))}
        </View>
      ) : null}
      {sections.nextSteps.length ? (
        <View style={styles.gap}>
          {heading('ai.feedback.nextSteps')}
          {sections.nextSteps.map((s, i) => (
            <Text key={i} style={{ color: theme.text, textAlign: 'auto' }}>{i + 1}. {s}</Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: typography.sizes.body, fontWeight: '700', textAlign: 'auto' },
  gap: { gap: spacing.xs },
});
