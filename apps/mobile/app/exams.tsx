import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, radius, spacing, typography } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, ChipRow, Muted, ProgressBar, Screen,
  SectionTitle, TextField, ToggleRow,
} from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { format, translate, type TranslationKey } from '../src/i18n';
import {
  EXAM_SKILLS, examApi, localExamSession, scoreLocally,
  type BuildInput, type ExamReport, type ExamSession,
} from '../src/features/exams/examApi';
import { SKILL_ROUTES } from '../src/features/practice/recommendations';
import { useOfflineStore } from '../src/features/offline/useOfflineStore';
import type { Skill } from '../src/store/useAppStore';

type Phase = 'builder' | 'exam' | 'results';
type AutosaveState = 'idle' | 'saving' | 'saved' | 'savedLocal' | 'failed';

function clock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Exam Center: builder + IELTS/TOEFL mock entry, timed attempt with
 * progress + autosave indicator, results with explanations, weakness and
 * recommended practice. Server-unavailable builder falls back to a labeled
 * local seed set; mocks never fake — they show the unconfigured state.
 */
export default function ExamsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);
  const authStatus = useAuthStore((s) => s.status);
  const enqueueOp = useOfflineStore((s) => s.enqueueOp);

  const [phase, setPhase] = useState<Phase>('builder');
  const [skill, setSkill] = useState<string>('mixed');
  const [level, setLevel] = useState('A2');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('5');
  const [timed, setTimed] = useState(true);
  const [duration, setDuration] = useState('10');
  const [starting, setStarting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [session, setSession] = useState<ExamSession | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [autosave, setAutosave] = useState<AutosaveState>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<ExamReport | null>(null);
  const [submitQueued, setSubmitQueued] = useState(false);
  const submittedRef = useRef(false);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const begin = useCallback((next: ExamSession) => {
    submittedRef.current = false;
    setSession(next); setAnswers({}); setIndex(0); setReport(null);
    setSubmitQueued(false); setAutosave('idle');
    setSecondsLeft(next.durationMinutes ? next.durationMinutes * 60 : null);
    setPhase('exam');
  }, []);

  const buildInput = (): BuildInput => ({
    skill, level, topic,
    count: Math.max(1, Math.min(50, Number(count) || 5)),
    timed, durationMinutes: Math.max(1, Math.min(180, Number(duration) || 10)),
  });

  const startBuilt = async () => {
    setStarting('build'); setNotice(null);
    const input = buildInput();
    const result = await examApi.build(input);
    setStarting(null);
    if (result.status === 'ok' && result.data) {
      let examSession = result.data;
      if (!examSession.attemptId) {
        const attempt = await examApi.startAttempt(examSession.examId);
        if (attempt.status === 'ok') examSession = { ...examSession, attemptId: attempt.data };
      }
      if (input.timed && !examSession.durationMinutes) {
        examSession = { ...examSession, durationMinutes: input.durationMinutes };
      }
      begin(examSession);
      return;
    }
    // Honest fallback: labeled local seed set, never a fake server exam.
    setNotice(result.status === 'unavailable' && result.reason === 'needsAuth'
      ? t('p4.needsAuth') : t('exams.localSet'));
    begin(localExamSession(input));
  };

  const startMock = async (examType: 'ielts' | 'toefl') => {
    setStarting(examType); setNotice(null);
    const result = await examApi.mock(examType);
    setStarting(null);
    if (result.status === 'ok' && result.data) {
      let examSession = result.data;
      if (!examSession.attemptId) {
        const attempt = await examApi.startAttempt(examSession.examId);
        if (attempt.status === 'ok') examSession = { ...examSession, attemptId: attempt.data };
      }
      begin(examSession);
      return;
    }
    setNotice(result.status === 'unavailable' && result.reason === 'needsAuth'
      ? t('p4.needsAuth')
      : result.status === 'unavailable' && result.reason === 'offline'
        ? t('p4.offline')
        : t('exams.mockUnavailable'));
  };

  const submit = useCallback(async () => {
    if (!session || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    if (session.source === 'server' && session.attemptId) {
      const result = await examApi.submit(session.attemptId, answers, session.questions);
      setSubmitting(false);
      if (result.status === 'ok') {
        setReport(result.data); setPhase('results'); return;
      }
      // Offline/unavailable: queue the submission, score locally, label it.
      await enqueueOp('exam.submit',
        { attemptId: session.attemptId, examId: session.examId, answers },
        { completion: { id: `exam-${session.attemptId}`, kind: 'exam', payload: { answers } } });
      setSubmitQueued(true);
      setReport(scoreLocally(session.questions, answers));
      setPhase('results');
      return;
    }
    await enqueueOp('exercise.complete',
      { kind: 'local-exam', examId: session.examId, answers },
      { completion: { id: `local-exam-${Date.now()}`, kind: 'exam', payload: { answers } } });
    setSubmitting(false);
    setReport(scoreLocally(session.questions, answers));
    setPhase('results');
  }, [session, answers, enqueueOp]);

  // Countdown; auto-submit at zero.
  useEffect(() => {
    if (phase !== 'exam' || secondsLeft === null) return;
    if (secondsLeft <= 0) { void submit(); return; }
    const id = setTimeout(() => setSecondsLeft((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(id);
  }, [phase, secondsLeft, submit]);

  // Debounced autosave: server PATCH, else offline queue (coalesced).
  useEffect(() => {
    if (phase !== 'exam' || !session || Object.keys(answers).length === 0) return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    setAutosave('saving');
    autosaveTimer.current = setTimeout(() => {
      void (async () => {
        if (session.source === 'server' && session.attemptId) {
          const result = await examApi.autosave(session.attemptId, answers);
          if (result.status === 'ok') { setAutosave('saved'); return; }
          await enqueueOp('exam.autosave',
            { attemptId: session.attemptId, answers },
            { coalesceKey: `exam-autosave:${session.attemptId}` });
          setAutosave(result.reason === 'offline' ? 'savedLocal' : 'failed');
          return;
        }
        await enqueueOp('exam.autosave',
          { examId: session.examId, answers },
          { coalesceKey: `exam-autosave:${session.examId}` });
        setAutosave('savedLocal');
      })();
    }, 800);
    return () => { if (autosaveTimer.current) clearTimeout(autosaveTimer.current); };
  }, [answers, phase, session, enqueueOp]);

  if (phase === 'exam' && session) {
    const question = session.questions[index];
    const answered = Object.keys(answers).length;
    const autosaveText = autosave === 'saving' ? t('exams.autosaveSaving')
      : autosave === 'saved' ? t('exams.autosaved')
      : autosave === 'savedLocal' ? t('exams.autosavedLocal')
      : autosave === 'failed' ? t('exams.autosaveFailed') : null;
    return (
      <Screen title={session.title} subtitle={session.source === 'local' ? t('exams.localSet') : t('p4.serverData')}>
        <View style={styles.row}>
          <Body>{format(t('exams.questionOf'), { current: index + 1, total: session.questions.length })}</Body>
          {secondsLeft !== null ? (
            <Text style={{ color: secondsLeft <= 60 ? palette.danger : theme.text, fontWeight: '700' }}>
              {format(t('exams.timeLeft'), { time: clock(secondsLeft) })}
            </Text>
          ) : null}
        </View>
        <ProgressBar value={session.questions.length ? answered / session.questions.length : 0}
          accessibilityLabel={t('exams.title')} />
        {autosaveText ? <Muted>{autosaveText}</Muted> : null}
        {question ? (
          <Card>
            <CardTitle>{question.prompt}</CardTitle>
            <Muted>{question.skill}</Muted>
            {question.options.map((option) => {
              const selected = answers[question.id] === option.id;
              return (
                <Pressable key={option.id} accessibilityRole="radio"
                  accessibilityState={{ selected }} accessibilityLabel={option.text}
                  onPress={() => setAnswers((a) => ({ ...a, [question.id]: option.id }))}
                  style={[styles.option, {
                    borderColor: selected ? theme.primary : theme.border,
                    backgroundColor: selected ? theme.background : theme.surface,
                  }]}>
                  <Text style={{ color: theme.text, textAlign: 'auto' }}>{option.text}</Text>
                </Pressable>
              );
            })}
          </Card>
        ) : null}
        <View style={styles.row}>
          <Button label={t('exams.prev')} variant="secondary" disabled={index === 0}
            onPress={() => setIndex((i) => Math.max(0, i - 1))} />
          <Button label={t('exams.next')} variant="secondary"
            disabled={index >= session.questions.length - 1}
            onPress={() => setIndex((i) => Math.min(session.questions.length - 1, i + 1))} />
        </View>
        <Muted>{format(t('exams.unanswered'), { count: session.questions.length - answered })}</Muted>
        <Button label={submitting ? t('exams.submitting') : t('exams.submit')}
          loading={submitting} onPress={() => { void submit(); }} />
      </Screen>
    );
  }

  if (phase === 'results' && report && session) {
    return (
      <Screen title={t('exams.results')} subtitle={session.title}>
        {submitQueued ? <Card><Body>{t('exams.submitQueued')}</Body></Card> : null}
        {session.source === 'local' ? <Muted>{t('exams.localSet')}</Muted> : null}
        <Card>
          <Text style={[styles.score, { color: theme.primary }]}>
            {format(t('exams.scoreLine'), {
              correct: report.correct, total: report.total, percent: report.percent,
            })}
          </Text>
          {report.bandEstimate ? (
            <Body>{format(t('exams.bandEstimate'), { score: report.bandEstimate })}</Body>
          ) : null}
          {report.bySkill.map((s) => (
            <Muted key={s.skill}>{`${s.skill}: ${s.correct}/${s.total}`}</Muted>
          ))}
        </Card>

        <SectionTitle>{t('exams.weakness')}</SectionTitle>
        {report.weakSkills.length === 0 ? (
          <Card><Body>{t('exams.noWeakness')}</Body></Card>
        ) : (
          <Card>
            {report.weakSkills.map((weak) => <Body key={weak}>{weak}</Body>)}
          </Card>
        )}
        {report.weakSkills.length > 0 ? (
          <>
            <SectionTitle>{t('exams.recommended')}</SectionTitle>
            <View style={styles.row}>
              {report.weakSkills.map((weak) => (
                <Button key={weak} label={weak} variant="secondary"
                  onPress={() => router.push((SKILL_ROUTES[weak as Skill] ?? '/practice') as never)} />
              ))}
            </View>
          </>
        ) : null}

        <SectionTitle>{t('exams.explanations')}</SectionTitle>
        {report.explanations.map((item, i) => (
          <Card key={item.questionId}>
            <CardTitle>{`${i + 1}. ${item.prompt}`}</CardTitle>
            <Text style={{ color: item.correct ? palette.success : palette.danger, textAlign: 'auto' }}>
              {item.correct ? '✓' : '✗'}{' '}
              {format(t('exams.yourAnswer'), { answer: item.yourText ?? t('exams.noAnswer') })}
            </Text>
            {!item.correct && item.correctText ? (
              <Body>{format(t('exams.correctAnswer'), { answer: item.correctText })}</Body>
            ) : null}
            {item.explanation ? <Muted>{item.explanation}</Muted> : null}
          </Card>
        ))}
        <Button label={t('exams.newExam')} onPress={() => { setPhase('builder'); setSession(null); }} />
      </Screen>
    );
  }

  return (
    <Screen title={t('exams.title')} subtitle={t('exams.subtitle')}>
      {notice ? <Card><Body>{notice}</Body></Card> : null}
      {authStatus === 'signedOut' ? (
        <Card>
          <Body>{t('p4.needsAuth')}</Body>
          <Button label={t('common.signIn')} variant="secondary"
            onPress={() => router.push('/auth/login')} />
        </Card>
      ) : null}

      <SectionTitle>{t('exams.mocks')}</SectionTitle>
      <Muted>{t('exams.mockNote')}</Muted>
      <View style={styles.row}>
        <Button label={t('exams.ielts')} loading={starting === 'ielts'}
          onPress={() => { void startMock('ielts'); }} />
        <Button label={t('exams.toefl')} variant="secondary" loading={starting === 'toefl'}
          onPress={() => { void startMock('toefl'); }} />
      </View>

      <SectionTitle>{t('exams.builder')}</SectionTitle>
      <Card>
        <Muted>{t('exams.skill')}</Muted>
        <ChipRow value={skill} onChange={setSkill} options={EXAM_SKILLS.map((s) => ({
          id: s, label: s === 'mixed' ? 'Mixed' : t(`skill.${s}` as TranslationKey),
        }))} />
        <Muted>{t('exams.level')}</Muted>
        <ChipRow value={level} onChange={setLevel}
          options={['A1', 'A2', 'B1', 'B2', 'C1'].map((l) => ({ id: l, label: l }))} />
        <TextField label={t('exams.topic')} value={topic} onChangeText={setTopic}
          placeholder={t('exams.topicPlaceholder')} />
        <ChipRow value={count} onChange={setCount}
          accessibilityLabel={t('exams.count')}
          options={['5', '10', '20'].map((c) => ({ id: c, label: `${c}` }))} />
        <Muted>{t('exams.count')}</Muted>
        <ToggleRow label={t('exams.timed')} description={t('exams.timedDesc')}
          value={timed} onChange={setTimed} />
        {timed ? (
          <>
            <Muted>{t('exams.duration')}</Muted>
            <ChipRow value={duration} onChange={setDuration}
              options={['5', '10', '20', '30'].map((d) => ({ id: d, label: d }))} />
          </>
        ) : null}
        <Button label={starting === 'build' ? t('exams.starting') : t('exams.start')}
          loading={starting === 'build'} onPress={() => { void startBuilt(); }} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  option: {
    borderWidth: 1, borderRadius: radius.md, padding: spacing.sm,
    minHeight: 44, justifyContent: 'center',
  },
  score: { fontSize: typography.sizes.title, fontWeight: '700', textAlign: 'auto' },
});
