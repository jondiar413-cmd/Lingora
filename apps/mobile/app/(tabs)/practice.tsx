import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  isDue, scheduleSrs, scoreQuiz,
  type QuizResult, type SrsGrade,
} from '@lingora/shared';
import { palette, radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen, StateView } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { seedFlashcards, seedQuiz, type Flashcard } from '../../src/data/seed';
import { useRouter } from 'expo-router';
import { format, translate, type TranslationKey } from '../../src/i18n';
import {
  fetchRecommendations, localRecommendations,
  type Recommendation, type RecommendationSource,
} from '../../src/features/practice/recommendations';
import { GamificationCards } from '../../src/features/progress/GamificationCards';
import { useOfflineStore } from '../../src/features/offline/useOfflineStore';

const GRADES: { label: string; grade: SrsGrade }[] = [
  { label: 'Again', grade: 1 },
  { label: 'Hard', grade: 3 },
  { label: 'Good', grade: 4 },
  { label: 'Easy', grade: 5 },
];

const ENTRIES: { route: string; titleKey: TranslationKey; descKey: TranslationKey }[] = [
  { route: '/tutors', titleKey: 'practice.aiChat', descKey: 'practice.aiChatDesc' },
  { route: '/speaking', titleKey: 'practice.speaking', descKey: 'practice.speakingDesc' },
  { route: '/writing', titleKey: 'practice.writing', descKey: 'practice.writingDesc' },
  { route: '/listening', titleKey: 'practice.listening', descKey: 'practice.listeningDesc' },
  { route: '/exams', titleKey: 'exams.entry', descKey: 'exams.entryDesc' },
  { route: '/offline', titleKey: 'offline.entry', descKey: 'offline.entryDesc' },
];

export default function PracticeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const addXp = useAppStore((s) => s.addXp);
  const locale = useAppStore((s) => s.locale);
  const skillProgress = useAppStore((s) => s.skillProgress);
  const t = (key: TranslationKey) => translate(locale, key);

  // Weakness-based recommendations: server first, labeled local fallback
  // (lowest on-device skills) when the endpoint is unreachable.
  const [recSource, setRecSource] = useState<RecommendationSource>('local');
  const [recommendations, setRecommendations] = useState<Recommendation[]>(() =>
    localRecommendations(skillProgress),
  );
  useEffect(() => {
    let cancelled = false;
    fetchRecommendations(skillProgress).then(({ source, items }) => {
      if (cancelled) return;
      setRecSource(source);
      setRecommendations(items);
    });
    return () => { cancelled = true; };
    // Fetch once on mount; skillProgress snapshot is the fallback input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Quiz (real local scoring via @lingora/shared scoreQuiz) ---
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const answeredCount = Object.keys(selected).length;

  const submitQuiz = () => {
    const scored = scoreQuiz(
      seedQuiz.map((q) => ({
        questionId: q.id,
        selectedOptionId: selected[q.id] ?? null,
        correctOptionId: q.correctOptionId,
        skill: q.skill,
      })),
    );
    setResult(scored);
    addXp(scored.correct * 5);
    // Stored locally + queued for sync (works offline).
    void useOfflineStore.getState().enqueueOp('exercise.complete',
      { kind: 'quiz', answers: selected, correct: scored.correct, total: scored.total },
      { completion: { id: `quiz-${Date.now()}`, kind: 'quiz',
        payload: { correct: scored.correct, total: scored.total } } });
  };
  const resetQuiz = () => { setSelected({}); setResult(null); };

  // --- Flashcards (real SM-2 scheduling via scheduleSrs) ---
  const [cards, setCards] = useState<Flashcard[]>(() => seedFlashcards());
  const [revealed, setRevealed] = useState(false);
  const [lastSchedule, setLastSchedule] = useState<string | null>(null);
  const dueCards = useMemo(() => cards.filter((c) => isDue(c.srs)), [cards]);
  const current = dueCards[0];

  const gradeCard = (grade: SrsGrade) => {
    if (!current) return;
    const next = scheduleSrs(current.srs, grade);
    setCards((prev) => prev.map((c) => (c.id === current.id ? { ...c, srs: next } : c)));
    setLastSchedule(
      `“${current.front}” next due in ${next.intervalDays} day(s) (${next.dueAt.slice(0, 10)}), ease ${next.easeFactor}.`,
    );
    setRevealed(false);
    addXp(2);
    void useOfflineStore.getState().enqueueOp('flashcard.review',
      { cardId: current.id, grade, reviewedAt: new Date().toISOString() },
      { completion: { id: `fc-review-${current.id}-${Date.now()}`, kind: 'flashcard',
        payload: { cardId: current.id, grade } } });
  };

  return (
    <Screen title={t('practice.title')} subtitle="Local quiz + spaced-repetition flashcards (seed content)">
      {ENTRIES.map((entry) => (
        <Card
          key={entry.route}
          onPress={() => router.push(entry.route as never)}
          accessibilityLabel={t(entry.titleKey)}
        >
          <Text style={[styles.prompt, { color: theme.text }]}>{t(entry.titleKey)}</Text>
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{t(entry.descKey)}</Text>
        </Card>
      ))}

      <Text style={[styles.section, { color: theme.text }]}>{t('practice.recommended')}</Text>
      <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
        {recSource === 'api' ? t('practice.recommendedApi') : t('practice.recommendedLocal')}
      </Text>
      {recommendations.map((rec) => (
        <Card key={rec.id}>
          <Text style={[styles.prompt, { color: theme.text }]}>
            {rec.title ??
              (rec.skill
                ? format(t('practice.focusSkill'), {
                    skill: t(`skill.${rec.skill}` as TranslationKey),
                  })
                : t('practice.recommended'))}
          </Text>
          {rec.reason ? (
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{rec.reason}</Text>
          ) : null}
          <Button
            label={t('practice.open')}
            variant="secondary"
            onPress={() => router.push(rec.route as never)}
          />
        </Card>
      ))}

      <Text style={[styles.section, { color: theme.text }]}>Quiz · A1 check</Text>
      <ProgressBar value={seedQuiz.length ? answeredCount / seedQuiz.length : 0} accessibilityLabel="Quiz progress" />
      {seedQuiz.map((q, qi) => (
        <Card key={q.id}>
          <Text style={[styles.prompt, { color: theme.text }]}>{qi + 1}. {q.prompt}</Text>
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{q.skill}</Text>
          {q.options.map((option) => {
            const isSelected = selected[q.id] === option.id;
            const showCorrect = result !== null && option.id === q.correctOptionId;
            const showWrong = result !== null && isSelected && option.id !== q.correctOptionId;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                disabled={result !== null}
                onPress={() => setSelected((s) => ({ ...s, [q.id]: option.id }))}
                style={[
                  styles.option,
                  {
                    borderColor: showCorrect ? palette.success : showWrong ? palette.danger : theme.border,
                    backgroundColor: isSelected ? theme.background : theme.surface,
                  },
                ]}
              >
                <Text style={{ color: theme.text, textAlign: 'auto' }}>
                  {option.text}{showCorrect ? ' ✓' : showWrong ? ' ✗' : ''}
                </Text>
              </Pressable>
            );
          })}
          {result !== null ? (
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{q.explanation}</Text>
          ) : null}
        </Card>
      ))}

      {result === null ? (
        <Button label={`Submit (${answeredCount}/${seedQuiz.length} answered)`} onPress={submitQuiz} />
      ) : (
        <Card>
          <Text style={[styles.prompt, { color: theme.text }]}>
            Score: {result.correct}/{result.total} ({result.scorePercent}%)
          </Text>
          {Object.entries(result.bySkill).map(([skill, s]) => (
            <Text key={skill} style={{ color: theme.textMuted, textAlign: 'auto' }}>
              {skill}: {s.correct}/{s.total}
            </Text>
          ))}
          <Text style={{ color: theme.text, textAlign: 'auto' }}>
            {result.weakSkills.length
              ? `Weak skills to review: ${result.weakSkills.join(', ')}`
              : 'No weak skills in this set — nice work.'}
          </Text>
          <Button label="Retry quiz" variant="secondary" onPress={resetQuiz} />
        </Card>
      )}

      <Text style={[styles.section, { color: theme.text }]}>
        Flashcards · {dueCards.length} due
      </Text>
      {current ? (
        <Card>
          <Text style={[styles.cardFront, { color: theme.text }]}>{current.front}</Text>
          {revealed ? (
            <>
              <Text style={{ color: theme.text, textAlign: 'auto' }}>{current.back}</Text>
              {current.hint ? (
                <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{current.hint}</Text>
              ) : null}
              <View style={styles.row}>
                {GRADES.map(({ label, grade }) => (
                  <Button key={label} label={label} variant="secondary" onPress={() => gradeCard(grade)} />
                ))}
              </View>
            </>
          ) : (
            <Button label="Show answer" onPress={() => setRevealed(true)} />
          )}
        </Card>
      ) : (
        <StateView state="empty" message="No cards due right now. Scheduled reviews will reappear on their due date." />
      )}
      <GamificationCards variant="practice" />
      {lastSchedule ? (
        <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{lastSchedule}</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  prompt: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  // Inner radius.md inside card radius.lg (nested-radius); ≥44pt target.
  option: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, minHeight: 44, justifyContent: 'center' },
  cardFront: { fontSize: typography.sizes.display, fontWeight: '700', textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
