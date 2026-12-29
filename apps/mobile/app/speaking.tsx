import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { Audio } from 'expo-av';
import { MVP_LEVELS, type CefrLevel } from '@lingora/shared';
import { palette, radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { minTouchTarget } from '../src/theme/tokens';
import { format, translate, type TranslationKey } from '../src/i18n';
import { useIsOnline } from '../src/lib/api';
import { AiApiError } from '../src/features/ai/aiApi';
import { SPEAKING_SENTENCES } from '../src/features/speech/sentences';
import { speak, stopSpeaking, type TtsLanguage } from '../src/features/speech/tts';
import {
  VoiceRecorder, loadPlayback, nextRecorderState,
  type RecorderState, type RecordingResult,
} from '../src/features/speech/recorder';
import {
  assessSpeech, transcribeSpeech, type SpeechAssessment,
} from '../src/features/speech/speechApi';

/**
 * Speaking practice: listen (on-device TTS), record (expo-av), play back,
 * then score. Server STT transcribes when configured; on 503
 * SPEECH_NOT_CONFIGURED we say so honestly and offer manual transcript
 * entry scored via POST /speech/assess. No transcript/score is invented.
 */
export default function SpeakingScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const placementLevel = useAppStore((s) => s.placementLevel);
  const online = useIsOnline();
  const t = (key: TranslationKey) => translate(locale, key);

  const [level, setLevel] = useState<CefrLevel>(
    placementLevel && MVP_LEVELS.includes(placementLevel) ? placementLevel : 'A1',
  );
  const sentences = SPEAKING_SENTENCES.filter((s) => s.level === level);
  const [sentenceId, setSentenceId] = useState<string>(sentences[0]?.id ?? SPEAKING_SENTENCES[0].id);
  const sentence = SPEAKING_SENTENCES.find((s) => s.id === sentenceId) ?? SPEAKING_SENTENCES[0];
  const [voice, setVoice] = useState<TtsLanguage>('en-US');

  const recorderRef = useRef(new VoiceRecorder());
  const soundRef = useRef<Audio.Sound | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [recorderState, setRecorderState] = useState<RecorderState>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recording, setRecording] = useState<RecordingResult | null>(null);
  const [playingMine, setPlayingMine] = useState(false);
  const [checking, setChecking] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [assessment, setAssessment] = useState<SpeechAssessment | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const stopPlayback = async () => {
    const sound = soundRef.current;
    soundRef.current = null;
    setPlayingMine(false);
    if (sound) {
      await sound.stopAsync().catch(() => undefined);
      await sound.unloadAsync().catch(() => undefined);
    }
  };

  useEffect(() => {
    const recorder = recorderRef.current;
    return () => {
      void stopSpeaking();
      void recorder.cancel();
      if (timerRef.current) clearInterval(timerRef.current);
      const sound = soundRef.current;
      if (sound) void sound.unloadAsync().catch(() => undefined);
    };
  }, []);

  const resetResult = () => {
    setAssessment(null);
    setTranscript(null);
    setNotice(null);
    setShowManual(false);
    setManualText('');
  };

  const selectSentence = (id: string) => {
    setSentenceId(id);
    setRecording(null);
    setRecorderState('idle');
    resetResult();
  };

  const startRecording = async () => {
    resetResult();
    await stopPlayback();
    setRecorderState((s) => nextRecorderState(s, 'request-permission'));
    try {
      const result = await recorderRef.current.start();
      if (result === 'permission-denied') {
        setRecorderState((s) => nextRecorderState(s, 'permission-denied'));
        setNotice(t('speech.permissionDenied'));
        setShowManual(true);
        return;
      }
      setRecorderState((s) => nextRecorderState(s, 'permission-granted'));
      setElapsedSec(0);
      timerRef.current = setInterval(() => setElapsedSec((v) => v + 1), 1000);
    } catch {
      setRecorderState((s) => nextRecorderState(s, 'fail'));
      setNotice(t('speech.error'));
    }
  };

  const stopRecording = async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    try {
      const result = await recorderRef.current.stop();
      setRecorderState((s) => nextRecorderState(s, 'stop'));
      if (result) setRecording(result);
      else setNotice(t('speech.noRecording'));
    } catch {
      setRecorderState((s) => nextRecorderState(s, 'fail'));
      setNotice(t('speech.error'));
    }
  };

  const playMine = async () => {
    if (!recording) return;
    if (playingMine) {
      await stopPlayback();
      return;
    }
    try {
      const sound = await loadPlayback(recording.uri);
      soundRef.current = sound;
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) void stopPlayback();
      });
      setPlayingMine(true);
      await sound.playAsync();
    } catch {
      setPlayingMine(false);
      setNotice(t('speech.error'));
    }
  };

  const checkPronunciation = async () => {
    if (!recording) {
      setNotice(t('speech.noRecording'));
      return;
    }
    setChecking(true);
    setNotice(null);
    try {
      const result = await transcribeSpeech({
        uri: recording.uri,
        targetText: sentence.text,
        language: voice,
        durationMs: recording.durationMs,
      });
      setTranscript(result.transcript);
      if (result.assessment) {
        setAssessment(result.assessment);
      } else {
        // Transcript without assessment: score it via /speech/assess.
        setAssessment(
          await assessSpeech({
            transcript: result.transcript,
            targetText: sentence.text,
            durationMs: recording.durationMs,
          }),
        );
      }
    } catch (err) {
      if (err instanceof AiApiError && err.kind === 'not-configured') {
        setNotice(t('speech.sttNotConfigured'));
        setShowManual(true);
      } else if (err instanceof AiApiError && err.kind === 'offline') {
        setNotice(t('speech.offline'));
        setShowManual(true);
      } else {
        setNotice(t('speech.error'));
        setShowManual(true);
      }
    } finally {
      setChecking(false);
    }
  };

  const assessManual = async () => {
    const text = manualText.trim();
    if (!text) return;
    setChecking(true);
    setNotice(null);
    try {
      setAssessment(
        await assessSpeech({
          transcript: text,
          targetText: sentence.text,
          durationMs: recording?.durationMs,
        }),
      );
      setTranscript(text);
    } catch (err) {
      setNotice(
        err instanceof AiApiError && err.kind === 'offline'
          ? t('speech.offline')
          : t('speech.error'),
      );
    } finally {
      setChecking(false);
    }
  };

  const scoreRow = (labelKey: TranslationKey, value: number) => (
    <View style={styles.gap}>
      <Text style={{ color: theme.text, textAlign: 'auto' }}>
        {t(labelKey)}: {Math.round(value)}%
      </Text>
      <ProgressBar value={value / 100} accessibilityLabel={t(labelKey)} />
    </View>
  );

  const wordColor = (status: string) =>
    status === 'correct'
      ? palette.success
      : status === 'missing'
        ? palette.danger
        : palette.warning;

  return (
    <Screen title={t('speech.title')} subtitle={t('speech.subtitle')}>
      <Text style={[styles.note, { color: theme.textMuted }]}>{t('speech.starterNote')}</Text>
      {online === false ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {t('speech.offline')}
          </Text>
        </Card>
      ) : null}
      {notice ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {notice}
          </Text>
        </Card>
      ) : null}

      <Text style={[styles.section, { color: theme.text }]}>{t('common.level')}</Text>
      <View style={styles.row}>
        {MVP_LEVELS.map((l) => (
          <Button
            key={l}
            label={l}
            variant={l === level ? 'primary' : 'secondary'}
            onPress={() => {
              setLevel(l);
              const first = SPEAKING_SENTENCES.find((s) => s.level === l);
              if (first) selectSentence(first.id);
            }}
          />
        ))}
      </View>

      <Text style={[styles.section, { color: theme.text }]}>{t('speech.chooseSentence')}</Text>
      {sentences.map((s) => (
        <Card key={s.id} onPress={() => selectSentence(s.id)} accessibilityLabel={s.text}>
          <Text style={{ color: s.id === sentenceId ? theme.primary : theme.text, textAlign: 'auto', fontWeight: s.id === sentenceId ? '700' : '400' }}>
            {s.text}
          </Text>
          {locale === 'fa' ? (
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{s.fa}</Text>
          ) : null}
        </Card>
      ))}

      <Card>
        <Text style={[styles.target, { color: theme.text }]}>{sentence.text}</Text>
        <Text style={[styles.section, { color: theme.text }]}>{t('speech.voice')}</Text>
        <View style={styles.row}>
          <Button
            label={t('speech.voiceUS')}
            variant={voice === 'en-US' ? 'primary' : 'secondary'}
            onPress={() => setVoice('en-US')}
          />
          <Button
            label={t('speech.voiceGB')}
            variant={voice === 'en-GB' ? 'primary' : 'secondary'}
            onPress={() => setVoice('en-GB')}
          />
        </View>
        <View style={styles.row}>
          <Button
            label={t('speech.listen')}
            variant="secondary"
            onPress={() => speak(sentence.text, { language: voice })}
          />
          <Button label={t('common.stop')} variant="ghost" onPress={() => void stopSpeaking()} />
        </View>

        {recorderState === 'recording' ? (
          <>
            <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
              {format(t('speech.recording'), { seconds: elapsedSec })}
            </Text>
            <Button label={t('speech.stopRecording')} onPress={() => void stopRecording()} />
          </>
        ) : (
          <Button
            label={t('speech.record')}
            loading={recorderState === 'requesting-permission'}
            onPress={() => void startRecording()}
          />
        )}

        {recording ? (
          <View style={styles.row}>
            <Button
              label={playingMine ? t('speech.stopPlayback') : t('speech.playMine')}
              variant="secondary"
              onPress={() => void playMine()}
            />
            <Button
              label={t('speech.check')}
              loading={checking}
              onPress={() => void checkPronunciation()}
            />
          </View>
        ) : null}
      </Card>

      {showManual ? (
        <Card>
          <Text style={[styles.section, { color: theme.text }]}>{t('speech.manualTranscript')}</Text>
          <TextInput
            value={manualText}
            onChangeText={setManualText}
            placeholder={t('speech.manualPlaceholder')}
            placeholderTextColor={theme.textMuted}
            accessibilityLabel={t('speech.manualTranscript')}
            multiline
            style={[
              styles.input,
              { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
            ]}
          />
          <Button
            label={t('speech.assessTyped')}
            loading={checking}
            disabled={manualText.trim().length === 0}
            onPress={() => void assessManual()}
          />
        </Card>
      ) : null}

      {transcript ? (
        <Card>
          <Text style={[styles.section, { color: theme.text }]}>{t('speech.transcript')}</Text>
          <Text style={{ color: theme.text, textAlign: 'auto' }}>{transcript}</Text>
        </Card>
      ) : null}

      {assessment ? (
        <Card>
          {scoreRow('speech.overall', assessment.overallScore)}
          {scoreRow('speech.accuracy', assessment.wordAccuracy)}
          {scoreRow('speech.completeness', assessment.completeness)}
          {scoreRow('speech.fluency', assessment.fluencyScore)}
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
            {format(t('speech.wpm'), { wpm: Math.round(assessment.wordsPerMinute) })}
          </Text>
          <Text style={[styles.section, { color: theme.text }]}>{t('speech.perWord')}</Text>
          <View style={styles.row}>
            {assessment.perWord.map((w, i) => (
              <Text
                key={i}
                style={{
                  color: wordColor(w.status),
                  fontWeight: '600',
                  textDecorationLine: w.status === 'missing' ? 'line-through' : 'none',
                }}
              >
                {w.word}
                {w.status === 'substituted' && w.heard ? ` (${w.heard})` : ''}
              </Text>
            ))}
          </View>
          {assessment.missingWords.length ? (
            <Text style={{ color: theme.text, textAlign: 'auto' }}>
              {t('speech.missing')}: {assessment.missingWords.join(', ')}
            </Text>
          ) : null}
          {assessment.extraWords.length ? (
            <Text style={{ color: theme.text, textAlign: 'auto' }}>
              {t('speech.extra')}: {assessment.extraWords.join(', ')}
            </Text>
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  target: { fontSize: typography.sizes.subtitle, fontWeight: '600', textAlign: 'auto' },
  note: { fontSize: typography.sizes.caption, textAlign: 'auto' },
  gap: { gap: spacing.xs },
  input: {
    borderWidth: 1, borderRadius: radius.md, minHeight: minTouchTarget,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: typography.sizes.body, textAlign: 'auto',
  },
});
