import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MVP_LEVELS, type CefrLevel } from '@lingora/shared';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen, StateView } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { seedCourses } from '../../src/data/seed';
import { translate } from '../../src/i18n';

export default function LearnScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const completedLessonIds = useAppStore((s) => s.completedLessonIds);
  const placementLevel = useAppStore((s) => s.placementLevel);
  const [level, setLevel] = useState<CefrLevel>(placementLevel ?? 'A1');
  const courses = seedCourses.filter((c) => c.level === level);

  return (
    <Screen title="Learn" subtitle="CEFR A1–B1 structured courses (seed content)">
      <View style={styles.row}>
        {MVP_LEVELS.map((l) => (
          <Button
            key={l}
            label={l}
            variant={l === level ? 'primary' : 'secondary'}
            onPress={() => setLevel(l)}
          />
        ))}
      </View>

      {courses.length === 0 ? <StateView state="empty" /> : null}
      {courses.map((course) => (
        <View key={course.id} style={styles.course}>
          <Text style={[styles.courseTitle, { color: theme.text }]}>{course.title}</Text>
          {course.chapters.map((chapter) => (
            <View key={chapter.id} style={styles.course}>
              <Text style={[styles.chapterTitle, { color: theme.textMuted }]}>{chapter.title}</Text>
              {chapter.lessons.map((lesson) => {
                const done = completedLessonIds.includes(lesson.id);
                return (
                  <Card
                    key={lesson.id}
                    onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })}
                    accessibilityLabel={lesson.title}
                  >
                    <View style={styles.row}>
                      <Text style={[styles.lessonTitle, { color: theme.text }]}>
                        {done ? '✓ ' : ''}{lesson.title}
                      </Text>
                      <Text style={{ color: theme.textMuted }}>{lesson.minutes} min</Text>
                    </View>
                    <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
                      {lesson.skill} · {lesson.objective}
                    </Text>
                  </Card>
                );
              })}
            </View>
          ))}
        </View>
      ))}
      <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
        {translate(locale, 'common.seedNote')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  course: { gap: spacing.sm },
  courseTitle: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  chapterTitle: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  lessonTitle: { flex: 1, fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
});
