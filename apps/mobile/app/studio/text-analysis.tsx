import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, Muted, Screen, TextField,
} from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { st, stf } from '../../src/i18n/studioStrings';
import {
  analyzeTextLocally, studioApi, type TextAnalysis,
} from '../../src/features/studio/studioApi';

export default function StudioTextAnalysisScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [text, setText] = useState('');
  const [result, setResult] = useState<TextAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const analyze = async () => {
    if (text.trim().length < 20) {
      setError(st(locale, 'studio.textTooShort'));
      return;
    }
    setError(null); setBusy(true);
    try {
      const r = await studioApi.analyzeText(text.trim());
      if (r.status === 'ok' && r.data) {
        // Fill word count locally if the server omitted it (real count).
        const local = analyzeTextLocally(text);
        setResult({ ...r.data, wordCount: r.data.wordCount || local.wordCount });
      } else {
        // Honest on-device statistics; no invented level/corrections.
        setResult(analyzeTextLocally(text));
      }
    } finally { setBusy(false); }
  };

  return (
    <Screen
      title={st(locale, 'studio.textAnalysis')}
      subtitle={st(locale, 'studio.textAnalysisDesc')}
    >
      <Card>
        <TextField
          label={st(locale, 'studio.bodyField')} value={text} onChangeText={setText}
          placeholder={st(locale, 'studio.textPlaceholder')} multiline
        />
        {error ? <Muted>{error}</Muted> : null}
        <Button
          label={busy ? st(locale, 'studio.analyzing') : st(locale, 'studio.analyze')}
          onPress={() => void analyze()} loading={busy}
        />
      </Card>

      {result ? (
        <Card>
          <Muted>
            {result.source === 'server'
              ? st(locale, 'studio.serverAnalysis')
              : st(locale, 'studio.localAnalysis')}
          </Muted>
          <View style={styles.row}>
            <Text style={{ color: theme.text, textAlign: 'auto' }}>
              {stf(locale, 'studio.wordCount', { count: result.wordCount })}
            </Text>
            {result.sentenceCount !== undefined ? (
              <Text style={{ color: theme.text, textAlign: 'auto' }}>
                {stf(locale, 'studio.sentenceCount', { count: result.sentenceCount })}
              </Text>
            ) : null}
            {result.uniqueWords !== undefined ? (
              <Text style={{ color: theme.text, textAlign: 'auto' }}>
                {stf(locale, 'studio.uniqueWords', { count: result.uniqueWords })}
              </Text>
            ) : null}
          </View>
          {result.avgSentenceWords !== undefined ? (
            <Muted>{stf(locale, 'studio.avgSentence', { count: result.avgSentenceWords })}</Muted>
          ) : null}
          {result.levelEstimate ? (
            <CardTitle>{stf(locale, 'studio.levelEstimate', { level: result.levelEstimate })}</CardTitle>
          ) : null}
          {result.longWords && result.longWords.length > 0 ? (
            <>
              <CardTitle>{st(locale, 'studio.longWords')}</CardTitle>
              <Body>{result.longWords.join(', ')}</Body>
            </>
          ) : null}
          {result.vocabulary.length > 0 ? (
            <>
              <CardTitle>{st(locale, 'studio.vocabulary')}</CardTitle>
              {result.vocabulary.map((v) => (
                <Text key={v.word} style={{ color: theme.text, textAlign: 'auto' }}>
                  {v.word}{v.level ? ` · ${v.level}` : ''}
                  {v.definition ? ` — ${v.definition}` : ''}
                </Text>
              ))}
            </>
          ) : null}
          {result.suggestions.length > 0 ? (
            <>
              <CardTitle>{st(locale, 'studio.suggestions')}</CardTitle>
              {result.suggestions.map((s, i) => <Body key={i}>{`• ${s}`}</Body>)}
            </>
          ) : null}
          {result.correctedText ? (
            <>
              <CardTitle>{st(locale, 'studio.suggestions')}</CardTitle>
              <Body>{result.correctedText}</Body>
            </>
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
});
