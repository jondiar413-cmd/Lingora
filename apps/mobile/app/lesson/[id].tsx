import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen, StateView } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { lessonById, seedDictionary } from '../../src/data/seed';
import {
  completeLessonApi,
  type NextLesson,
} from '../../src/features/learning/learningApi';

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const completedLessonIds = useAppStore((s) => s.completedLessonIds);
  const completeLesson = useAppStore((s) => s.completeLesson);
  const lesson = id ? lessonById(id) : undefined;
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [nextLesson, setNextLesson] = useState<NextLesson | null>(null);

  if (!lesson) {
    return (
      <Screen title="Lesson">
        <StateView
          state="error"
          message="Lesson not found in the seed content. It may arrive with the CMS."
          onRetry={() => router.back()}
        />
      </Screen>
    );
  }

  const done = completedLessonIds.includes(lesson.id);
  const vocab = seedDictionary.filter((e) => lesson.vocabulary.includes(e.headword));

  const onComplete = async () => {
    // Local progress first (works offline / as guest), then sync via
    // POST /learning/lessons/:id/complete and show GET /learning/next.
    if (!done) completeLesson(lesson.id, lesson.minutes);
    setSyncing(true);
    setSyncMessage(null);
    setNeedsAuth(false);
    const result = await completeLessonApi(lesson.id);
    setSyncing(false);
    if (result.ok) {
      setNextLesson(result.next);
      setSyncMessage(result.message ?? 'Progress synced to your account.');
    } else {
      setSyncMessage(result.message);
      setNeedsAuth(result.needsAuth);
    }
  };

  return (
    <Screen title={lesson.title} subtitle={`${lesson.level} · ${lesson.skill} · ${lesson.minutes} min`}>
      <Card>
        <Text style={[styles.section, { color: theme.text }]}>Goal</Text>
        <Text style={{ color: theme.text, textAlign: 'auto' }}>{lesson.objective}</Text>
      </Card>

      <Card>
        {lesson.body.map((paragraph, i) => (
          <Text key={i} style={{ color: theme.text, textAlign: 'auto', lineHeight: 24 }}>
            {paragraph}
          </Text>
        ))}
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>Examples</Text>
      {lesson.examples.map((example, i) => (
        <Card key={i}>
          <Text style={{ color: theme.text, textAlign: 'auto' }}>{example.en}</Text>
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{example.fa}</Text>
        </Card>
      ))}

      {vocab.length ? (
        <>
          <Text style={[styles.section, { color: theme.text }]}>Key vocabulary</Text>
          <Card>
            {vocab.map((entry) => (
              <View key={entry.id} style={styles.row}>
                <Text style={{ color: theme.text, fontWeight: '600', textAlign: 'auto' }}>
                  {entry.headword}
                </Text>
                <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
                  {entry.phonetic} · {entry.definitionFa}
                </Text>
              </View>
            ))}
            <Button label="Open dictionary" variant="secondary" onPress={() => router.push('/dictionary')} />
          </Card>
        </>
      ) : null}

      {/* One primary CTA per screen. */}
      <Button
        label={done ? 'Completed ✓ — sync progress' : 'Mark lesson complete (+20 XP)'}
        disabled={syncing}
        loading={syncing}
        onPress={onComplete}
      />
      {syncMessage ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {syncMessage}
          </Text>
          {needsAuth ? (
            <Button label="Sign in to sync" onPress={() => router.push('/auth/login')} />
          ) : null}
        </Card>
      ) : null}
      {nextLesson ? (
        <>
          <Text style={[styles.section, { color: theme.text }]}>Next lesson</Text>
          <Card>
            <Text style={{ color: theme.text, fontWeight: '700', textAlign: 'auto' }}>
              {nextLesson.title}
            </Text>
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
              {[nextLesson.level, nextLesson.skill, nextLesson.minutes ? `${nextLesson.minutes} min` : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {nextLesson.objective ? (
              <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{nextLesson.objective}</Text>
            ) : null}
            {lessonById(nextLesson.id) ? (
              <Button
                label="Continue to next lesson"
                variant="secondary"
                onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })}
              />
            ) : (
              <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
                This lesson comes from the server; its content is not in the
                local seed bundle yet.
              </Text>
            )}
          </Card>
        </>
      ) : null}
      <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
        Seed lesson content — production lessons come from the CMS via the backend.
        Audio/speaking practice for this lesson is not connected yet.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
