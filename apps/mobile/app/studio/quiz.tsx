import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing } from '@lingora/design-tokens';
import {
  Button, Card, CardTitle, Muted, Screen, StateView, TextField,
} from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { st, stf } from '../../src/i18n/studioStrings';
import type { UnavailableReason } from '../../src/lib/apiResult';
import {
  loadLocalStudio, localId, saveLocalStudio, scoreQuizLocally, studioApi,
  validateQuizDraft, type QuizQuestion, type QuizResult, type StudioQuiz,
} from '../../src/features/studio/studioApi';
import { SourceBanner } from '../../src/features/studio/StudioChrome';

interface DraftQuestion { prompt: string; options: string[]; correctIndex: number }
const emptyDraft = (): DraftQuestion => ({ prompt: '', options: ['', ''], correctIndex: 0 });

export default function StudioQuizScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [quizzes, setQuizzes] = useState<StudioQuiz[]>([]);
  const [source, setSource] = useState<'server' | 'local' | 'loading'>('loading');
  const [reason, setReason] = useState<UnavailableReason | undefined>();
  const [title, setTitle] = useState('');
  const [drafts, setDrafts] = useState<DraftQuestion[]>([emptyDraft()]);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<StudioQuiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [cannotScore, setCannotScore] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await studioApi.quizzes();
    if (r.status === 'ok') {
      setQuizzes(r.data); setSource('server'); setReason(undefined);
      return;
    }
    const { data } = await loadLocalStudio();
    setQuizzes(data.quizzes); setSource('local'); setReason(r.reason);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const saveQuiz = async () => {
    const questions: QuizQuestion[] = drafts.map((d, qi) => ({
      id: `q-${qi + 1}`,
      prompt: d.prompt.trim(),
      options: d.options.map((text, oi) => ({ id: `opt-${oi}`, text: text.trim() }))
        .filter((o) => o.text),
      correctOptionId: `opt-${d.correctIndex}`,
    }));
    if (validateQuizDraft(title, questions)) {
      setError(st(locale, 'studio.quizNeedsQuestion'));
      return;
    }
    setError(null); setBusy(true);
    try {
      const r = await studioApi.createQuiz({ title: title.trim(), questions });
      if (r.status === 'ok' && r.data) {
        setQuizzes((prev) => [r.data as StudioQuiz, ...prev]); setSource('server');
      } else {
        const quiz: StudioQuiz = {
          id: localId('quiz'), title: title.trim(), questions,
          source: 'local', pendingSync: true,
        };
        const next = [quiz, ...quizzes];
        setQuizzes(next);
        const { data } = await loadLocalStudio();
        await saveLocalStudio({ ...data, quizzes: next.filter((q) => q.source === 'local') });
        setSource('local');
        if (r.status === 'unavailable') setReason(r.reason);
      }
      setTitle(''); setDrafts([emptyDraft()]);
    } finally { setBusy(false); }
  };

  const submit = async () => {
    if (!active || busy) return;
    setBusy(true); setCannotScore(false);
    try {
      if (active.source === 'server') {
        const r = await studioApi.submitQuiz(active, answers);
        if (r.status === 'ok' && r.data) { setResult(r.data); return; }
        // Fall through to local scoring only if the answer key is present.
      }
      const local = scoreQuizLocally(active.questions, answers);
      if (local) setResult(local);
      else setCannotScore(true);
    } finally { setBusy(false); }
  };

  return (
    <Screen title={st(locale, 'studio.quiz')} subtitle={st(locale, 'studio.quizDesc')}>
      <SourceBanner source={source} reason={reason} />

      {active ? (
        <Card>
          <CardTitle>{active.title}</CardTitle>
          {result ? (
            <>
              <Text style={{ color: theme.text, fontWeight: '700', textAlign: 'auto' }}>
                {stf(locale, 'studio.quizResult', {
                  correct: result.correct, total: result.total, percent: result.percent,
                })}
              </Text>
              <Muted>
                {result.source === 'server'
                  ? st(locale, 'studio.quizServerScore')
                  : st(locale, 'studio.quizLocalScore')}
              </Muted>
              <Button
                label={st(locale, 'common.back')} variant="secondary"
                onPress={() => { setActive(null); setResult(null); setAnswers({}); }}
              />
            </>
          ) : (
            <>
              {active.questions.map((q, qi) => (
                <View key={q.id} style={styles.question}>
                  <Muted>{stf(locale, 'studio.questionOf', { current: qi + 1, total: active.questions.length })}</Muted>
                  <Text style={{ color: theme.text, fontWeight: '600', textAlign: 'auto' }}>{q.prompt}</Text>
                  {q.options.map((option) => {
                    const selected = answers[q.id] === option.id;
                    return (
                      <Pressable
                        key={option.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={option.text}
                        onPress={() => setAnswers((prev) => ({ ...prev, [q.id]: option.id }))}
                        style={[styles.option, {
                          borderColor: selected ? theme.primary : theme.border,
                          backgroundColor: selected ? theme.background : theme.surface,
                        }]}
                      >
                        <Text style={{ color: theme.text, textAlign: 'auto', fontWeight: selected ? '700' : '400' }}>
                          {option.text}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
              {cannotScore ? <Muted>{st(locale, 'studio.quizCannotScore')}</Muted> : null}
              <View style={styles.row}>
                <Button label={st(locale, 'studio.submitQuiz')} onPress={() => void submit()} loading={busy} />
                <Button
                  label={st(locale, 'studio.cancel')} variant="ghost"
                  onPress={() => { setActive(null); setAnswers({}); }}
                />
              </View>
            </>
          )}
        </Card>
      ) : (
        <>
          <Card>
            <CardTitle>{st(locale, 'studio.newQuiz')}</CardTitle>
            <TextField label={st(locale, 'studio.quizTitle')} value={title} onChangeText={setTitle} />
            {drafts.map((draft, qi) => (
              <View key={qi} style={styles.question}>
                <TextField
                  label={`${st(locale, 'studio.question')} ${qi + 1}`}
                  value={draft.prompt}
                  onChangeText={(text) => setDrafts((prev) =>
                    prev.map((d, i) => (i === qi ? { ...d, prompt: text } : d)))}
                />
                {draft.options.map((option, oi) => (
                  <View key={oi} style={styles.optionRow}>
                    <View style={styles.flex}>
                      <TextField
                        label={stf(locale, 'studio.option', { n: oi + 1 })}
                        value={option}
                        onChangeText={(text) => setDrafts((prev) => prev.map((d, i) =>
                          i === qi
                            ? { ...d, options: d.options.map((o, j) => (j === oi ? text : o)) }
                            : d))}
                      />
                    </View>
                    <Button
                      label={draft.correctIndex === oi ? `✓ ${st(locale, 'studio.correctOption')}` : st(locale, 'studio.correctOption')}
                      variant={draft.correctIndex === oi ? 'primary' : 'ghost'}
                      onPress={() => setDrafts((prev) =>
                        prev.map((d, i) => (i === qi ? { ...d, correctIndex: oi } : d)))}
                    />
                  </View>
                ))}
                {draft.options.length < 4 ? (
                  <Button
                    label={stf(locale, 'studio.option', { n: draft.options.length + 1 })}
                    variant="ghost"
                    onPress={() => setDrafts((prev) => prev.map((d, i) =>
                      i === qi ? { ...d, options: [...d.options, ''] } : d))}
                  />
                ) : null}
              </View>
            ))}
            {error ? <Muted>{error}</Muted> : null}
            <View style={styles.row}>
              <Button
                label={st(locale, 'studio.addQuestion')} variant="secondary"
                onPress={() => setDrafts((prev) => [...prev, emptyDraft()])}
              />
              <Button label={st(locale, 'studio.saveQuiz')} onPress={() => void saveQuiz()} loading={busy} />
            </View>
          </Card>

          {source === 'loading' ? <StateView state="loading" /> : null}
          {source !== 'loading' && quizzes.length === 0 ? (
            <StateView state="empty" message={st(locale, 'studio.empty')} />
          ) : null}
          {quizzes.map((quiz) => (
            <Card key={quiz.id}>
              <CardTitle>{quiz.title}</CardTitle>
              <Muted>{stf(locale, 'studio.questionsCount', { count: quiz.questions.length })}</Muted>
              {quiz.source === 'local' ? <Muted>{st(locale, 'studio.localOnly')}</Muted> : null}
              <Button
                label={st(locale, 'studio.startQuiz')} variant="secondary"
                onPress={() => {
                  void (async () => {
                    // Server list rows carry no questions; /take strips answers.
                    if (quiz.source === 'server' && quiz.questions.length === 0) {
                      const r = await studioApi.takeQuiz(quiz.id);
                      if (r.status === 'ok' && r.data && r.data.questions.length > 0) {
                        setActive(r.data); setAnswers({}); setResult(null);
                        return;
                      }
                      setError(st(locale, 'studio.quizCannotScore'));
                      return;
                    }
                    setActive(quiz); setAnswers({}); setResult(null);
                  })();
                }}
              />
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  question: { gap: spacing.sm },
  optionRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
  flex: { flex: 1 },
  option: {
    borderWidth: 1, borderRadius: radius.md, minHeight: 44,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, justifyContent: 'center',
  },
});
