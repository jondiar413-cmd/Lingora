import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen, TextField } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAuthStore } from '../../src/store/useAuthStore';
import {
  authErrorMessage,
  isValidEmail,
  register,
} from '../../src/features/auth/authApi';

export default function RegisterScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const setSession = useAuthStore((s) => s.setSession);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const onRegister = async () => {
    setError(null); setNotice(null);
    if (!displayName.trim()) { setError('Enter your name.'); return; }
    if (!isValidEmail(email)) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    setBusy(true);
    try {
      const outcome = await register(displayName, email, password);
      if (outcome.session) {
        await setSession(outcome.session);
        // New learners start with the placement entry screen.
        router.replace('/placement');
        return;
      }
      // No tokens returned (e.g. email verification required first):
      // say so honestly instead of pretending the account is signed in.
      setNotice(
        outcome.message ??
          'Account created. Verify your email, then sign in.',
      );
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Create account" subtitle="Start learning English with LINGORA (A1–B1)">
      <Card>
        <TextField
          label="Name"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Your name"
          autoComplete="name"
          textContentType="name"
        />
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
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="At least 8 characters"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
        />
        {error ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.text }]}>{error}</Text>
        ) : null}
        {notice ? (
          <Text style={[styles.message, { color: theme.textMuted }]}>{notice}</Text>
        ) : null}
        <Button label="Create account" loading={busy} onPress={onRegister} />
        <View style={styles.row}>
          <Button label="Already have an account? Sign in" variant="secondary" onPress={() => router.push('/auth/login')} />
          {notice ? (
            <Button label="Resend verification email" variant="ghost" onPress={() => router.push('/auth/recover')} />
          ) : null}
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  message: { fontSize: typography.sizes.body, textAlign: 'auto' },
});
