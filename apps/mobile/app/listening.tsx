import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { format, translate, type TranslationKey } from '../src/i18n';
import { LISTENING_EXERCISES } from '../src/features/listening/content';
import {
  LISTENING_SPEEDS, advanceAfterSegment, initialPlayerState, nextSegment,
  prevSegment, resetPlayer, scoreAnswers, setPlaying, setSpeed,
  toggleSubtitles, type PlayerState,
} from '../src/features/listening/player';
import { speak, stopSpeaking } from '../src/features/speech/tts';

/**
 * Listening practice with bundled starter scripts, clearly labeled:
 * audio is on-device TTS read segment by segment (not recorded speakers).
 * Speed control, segment repeat/prev/next, fa/en subtitles toggle, and
 * comprehension questions with local scoring + explanations.
 */
export default function ListeningScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);

  const [exerciseId, setExerciseId] = useState(LISTENING_EXERCISES[0].id);
  const exercise =
    LISTENING_EXERCISES.find((e) => e.id === exerciseId) ?? LISTENING_EXERCISES[0];
  const [player, setPlayer] = useState<PlayerState>(initialPlayerState);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  const playerRef = useRef(player);
  playerRef.current = player;
  const exerciseRef = useRef(exercise);
  exerciseRef.current = exercise;

  useEffect(() => () => void stopSpeaking(), []);

  const segment = exercise.segments[player.segmentIndex];

  const speakSegment = (state: PlayerState) => {
    const ex = exerciseRef.current;
    const seg = ex.segments[state.segmentIndex];
    if (!seg) return;
    speak(`${seg.speaker}: ${seg.en}`, {
      rate: state.speed,
      onDone: () => {
        // Only auto-advance if still playing the same exercise/segment.
        const current = playerRef.current;
        if (!current.playing || exerciseRef.current.id !== ex.id) return;
        const next = advanceAfterSegment(current, ex.segments.length);
        if (next) {
          setPlayer(next);
          speakSegment(next);
        } else {
          setPlayer((s) => setPlaying(s, false));
        }
      },
      onError: () => setPlayer((s) => setPlaying(s, false)),
    });
  };

  const play = () => {
    const next = setPlaying(player, true);
    setPlayer(next);
    speakSegment(next);
  };

  const pause = () => {
    setPlayer((s) => setPlaying(s, false));
    void stopSpeaking();
  };

  const goTo = (next: PlayerState) => {
    const wasPlaying = player.playing;
    const state = setPlaying(next, wasPlaying);
    setPlayer(state);
    if (wasPlaying) speakSegment(state);
  };

  const repeat = () => {
    const state = setPlaying(player, true);
    setPlayer(state);
    speakSegment(state);
  };

  const selectExercise = (id: string) => {
    void stopSpeaking();
    setExerciseId(id);
    setPlayer((s) => resetPlayer(s));
    setAnswers({});
    setChecked(false);
  };

  const result = checked ? scoreAnswers(exercise.questions, answers) : null;

  return (
    <Screen title={t('listening.title')} subtitle={t('listening.subtitle')}>
      <Text style={[styles.note, { color: theme.textMuted }]}>{t('listening.starterNote')}</Text>

      <Text style={[styles.section, { color: theme.text }]}>{t('listening.choose')}</Text>
      <View style={styles.row}>
        {LISTENING_EXERCISES.map((e) => (
          <Button
            key={e.id}
            label={`${locale === 'fa' ? e.titleFa : e.title} · ${e.level}`}
            variant={e.id === exerciseId ? 'primary' : 'secondary'}
            onPress={() => selectExercise(e.id)}
          />
        ))}
      </View>

      <Card>
        <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
          {format(t('listening.segment'), {
            current: player.segmentIndex + 1,
            total: exercise.segments.length,
          })}
        </Text>
        <ProgressBar
          value={(player.segmentIndex + 1) / exercise.segments.length}
          accessibilityLabel={t('listening.segment')}
        />
        {player.subtitlesVisible && segment ? (
          <View style={styles.gap}>
            <Text style={[styles.speaker, { color: theme.primary }]}>{segment.speaker}</Text>
            <Text style={{ color: theme.text, textAlign: 'auto' }}>{segment.en}</Text>
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{segment.fa}</Text>
          </View>
        ) : null}

        <View style={styles.row}>
          {player.playing ? (
            <Button label={t('listening.pause')} onPress={pause} />
          ) : (
            <Button label={t('listening.play')} onPress={play} />
          )}
          <Button
            label={t('listening.prev')}
            variant="secondary"
            disabled={player.segmentIndex === 0}
            onPress={() => goTo(prevSegment(player, exercise.segments.length))}
          />
          <Button label={t('listening.repeat')} variant="secondary" onPress={repeat} />
          <Button
            label={t('listening.next')}
            variant="secondary"
            disabled={player.segmentIndex >= exercise.segments.length - 1}
            onPress={() => goTo(nextSegment(player, exercise.segments.length))}
          />
        </View>

        <Text style={[styles.section, { color: theme.text }]}>{t('listening.speed')}</Text>
        <View style={styles.row}>
          {LISTENING_SPEEDS.map((speed) => (
            <Button
              key={speed}
              label={`${speed}×`}
              variant={player.speed === speed ? 'primary' : 'secondary'}
              onPress={() => {
                const next = setSpeed(player, speed);
                setPlayer(next);
                if (next.playing) speakSegment(next);
              }}
            />
          ))}
          <Button
            label={player.subtitlesVisible ? t('listening.hideSubtitles') : t('listening.showSubtitles')}
            variant="ghost"
            onPress={() => setPlayer((s) => toggleSubtitles(s))}
          />
        </View>
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>{t('listening.questions')}</Text>
      {exercise.questions.map((q, qi) => (
        <Card key={q.id}>
          <Text style={[styles.prompt, { color: theme.text }]}>
            {qi + 1}. {locale === 'fa' ? q.promptFa : q.prompt}
          </Text>
          {q.options.map((option) => {
            const isSelected = answers[q.id] === option.id;
            const showCorrect = checked && option.id === q.correctOptionId;
            const showWrong = checked && isSelected && option.id !== q.correctOptionId;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                disabled={checked}
                onPress={() => setAnswers((a) => ({ ...a, [q.id]: option.id }))}
                style={[
                  styles.option,
                  {
                    borderColor: showCorrect
                      ? palette.success
                      : showWrong
                        ? palette.danger
                        : theme.border,
                    backgroundColor: isSelected ? theme.background : theme.surface,
                  },
                ]}
              >
                <Text style={{ color: theme.text, textAlign: 'auto' }}>
                  {locale === 'fa' ? option.textFa : option.text}
                  {showCorrect ? ' ✓' : showWrong ? ' ✗' : ''}
                </Text>
              </Pressable>
            );
          })}
          {checked && result ? (
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
              {result.perQuestion[q.id] ? t('listening.correct') : t('listening.incorrect')}
              {' — '}
              {locale === 'fa' ? q.explanationFa : q.explanation}
            </Text>
          ) : null}
        </Card>
      ))}

      {result ? (
        <Card>
          <Text style={[styles.prompt, { color: theme.text }]}>
            {format(t('listening.result'), { correct: result.correct, total: result.total })}
          </Text>
          <Button
            label={t('listening.retry')}
            variant="secondary"
            onPress={() => {
              setAnswers({});
              setChecked(false);
            }}
          />
        </Card>
      ) : (
        <Button
          label={t('listening.checkAnswers')}
          disabled={Object.keys(answers).length < exercise.questions.length}
          onPress={() => setChecked(true)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  prompt: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  speaker: { fontSize: typography.sizes.body, fontWeight: '700', textAlign: 'auto' },
  note: { fontSize: typography.sizes.caption, textAlign: 'auto' },
  gap: { gap: spacing.xs },
  option: {
    borderWidth: 1, borderRadius: radius.md, padding: spacing.sm,
    minHeight: 44, justifyContent: 'center',
  },
});
