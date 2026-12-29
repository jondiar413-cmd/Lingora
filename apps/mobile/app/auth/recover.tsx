import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { typography } from '@lingora/design-tokens';
import { Button, Card, Screen, TextField } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import {
  authErrorMessage,
  isValidEmail,
  requestEmailVerification,
  requestPasswordReset,
} from '../../src/features/auth/authApi';

/**
 * Verify-email / password-reset *request* entry. The API emails a link;
 * completing verification/reset happens from that link, so this screen
 * only sends the request and reports the server's response verbatim.
 */
export default function RecoverScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'verify' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const send = async (kind: 'verify' | 'reset') => {
    setError(null); setNotice(null);
    if (!isValidEmail(email)) { setError('Enter a valid email address.'); return; }
    setBusy(kind);
    try {
      setNotice(
        kind === 'verify'
          ? await requestEmailVerification(email)
          : await requestPasswordReset(email),
      );
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      title="Email verification & password reset"
      subtitle="We will email you a link — no code is entered in the app"
    >
      <Card>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
        />
        {error ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.text }]}>{error}</Text>
        ) : null}
        {notice ? (
          <Text style={[styles.message, { color: theme.textMuted }]}>{notice}</Text>
        ) : null}
        <Button
          label="Send password-reset email"
          loading={busy === 'reset'}
          onPress={() => send('reset')}
        />
        <Button
          label="Resend verification email"
          variant="secondary"
          loading={busy === 'verify'}
          onPress={() => send('verify')}
        />
        <Button label="Back to sign in" variant="ghost" onPress={() => router.push('/auth/login')} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  message: { fontSize: typography.sizes.body, textAlign: 'auto' },
});
