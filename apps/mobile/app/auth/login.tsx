import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen, TextField } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAuthStore } from '../../src/store/useAuthStore';
import {
  authErrorMessage,
  fetchOAuthStatus,
  isValidEmail,
  login,
  requestOtp,
  verifyOtp,
  type OAuthProvider,
  type OAuthStatus,
} from '../../src/features/auth/authApi';

const OAUTH_PROVIDERS: { provider: OAuthProvider; label: string }[] = [
  { provider: 'google', label: 'Continue with Google' },
  { provider: 'apple', label: 'Continue with Apple' },
];

export default function LoginScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [oauth, setOauth] = useState<OAuthStatus[] | null>(null);

  // Honest OAuth state comes from the API, never from a local guess.
  useEffect(() => {
    let cancelled = false;
    Promise.all(OAUTH_PROVIDERS.map((p) => fetchOAuthStatus(p.provider))).then(
      (statuses) => { if (!cancelled) setOauth(statuses); },
    );
    return () => { cancelled = true; };
  }, []);

  const onLogin = async () => {
    setError(null); setNotice(null);
    if (!isValidEmail(email)) { setError('Enter a valid email address.'); return; }
    if (!password) { setError('Enter your password.'); return; }
    setBusy('login');
    try {
      const outcome = await login(email, password);
      if (!outcome.session) {
        setNotice(outcome.message ?? 'The server did not return a session. Verify your email, then sign in.');
        return;
      }
      await setSession(outcome.session);
      router.replace('/(tabs)');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const onRequestOtp = async () => {
    setError(null); setNotice(null);
    if (phone.trim().length < 7) { setError('Enter your phone number (with country code) for OTP sign-in.'); return; }
    setBusy('otp-request');
    try {
      setNotice(await requestOtp(phone));
      setOtpRequested(true);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const onVerifyOtp = async () => {
    setError(null); setNotice(null);
    if (!otpCode.trim()) { setError('Enter the code you received.'); return; }
    setBusy('otp-verify');
    try {
      const outcome = await verifyOtp(phone, otpCode);
      if (!outcome.session) {
        setNotice(outcome.message ?? 'The server did not return a session for that code.');
        return;
      }
      await setSession(outcome.session);
      router.replace('/(tabs)');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title="Sign in" subtitle="Welcome back to LINGORA — Learn Beyond Limits">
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
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="Your password"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="password"
          textContentType="password"
        />
        {error ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.text }]}>{error}</Text>
        ) : null}
        {notice ? (
          <Text style={[styles.message, { color: theme.textMuted }]}>{notice}</Text>
        ) : null}
        <Button label="Sign in" loading={busy === 'login'} onPress={onLogin} />
        <View style={styles.row}>
          <Button label="Create account" variant="secondary" onPress={() => router.push('/auth/register')} />
          <Button label="Forgot password / verify email" variant="ghost" onPress={() => router.push('/auth/recover')} />
        </View>
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>Other sign-in methods</Text>
      <Card>
        {OAUTH_PROVIDERS.map(({ provider, label }) => {
          const status = oauth?.find((s) => s.provider === provider);
          return (
            <View key={provider} style={styles.oauthRow}>
              {/* Disabled until the API reports the provider configured AND
                  an in-app OAuth flow exists — no fake sign-in. */}
              <Button
                label={status && !status.configured ? `${label} — not configured` : label}
                variant="secondary"
                disabled
              />
              <Text style={[styles.message, { color: theme.textMuted }]}>
                {status ? status.detail : 'Checking availability with the server…'}
              </Text>
            </View>
          );
        })}
      </Card>

      <Card>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Sign in with a one-time code (OTP)</Text>
        <Text style={[styles.message, { color: theme.textMuted }]}>
          Availability depends on server configuration; if OTP is not
          configured, the server response will say so.
        </Text>
        <TextField
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          placeholder="+98 …"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
        />
        <Button
          label="Send code"
          variant="secondary"
          loading={busy === 'otp-request'}
          onPress={onRequestOtp}
        />
        {otpRequested ? (
          <>
            <TextField
              label="One-time code"
              value={otpCode}
              onChangeText={setOtpCode}
              placeholder="123456"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
            />
            <Button label="Verify code and sign in" loading={busy === 'otp-verify'} onPress={onVerifyOtp} />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  cardTitle: { fontSize: typography.sizes.body, fontWeight: '700', textAlign: 'auto' },
  message: { fontSize: typography.sizes.body, textAlign: 'auto' },
  oauthRow: { gap: spacing.xs },
});
