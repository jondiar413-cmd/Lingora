import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';
import { initObservability } from '../src/lib/observability';
import { useAuthStore } from '../src/store/useAuthStore';

function RootStack() {
  const { theme, resolvedMode } = useTheme();
  return (
    <>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.surface },
          headerTintColor: theme.text,
          contentStyle: { backgroundColor: theme.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="dictionary" options={{ title: 'Dictionary' }} />
        <Stack.Screen name="tutors" options={{ title: 'AI Tutors' }} />
        <Stack.Screen name="speaking" options={{ title: 'Speaking' }} />
        <Stack.Screen name="writing" options={{ title: 'Writing' }} />
        <Stack.Screen name="listening" options={{ title: 'Listening' }} />
        <Stack.Screen name="lesson/[id]" options={{ title: 'Lesson' }} />
        <Stack.Screen name="auth/login" options={{ title: 'Sign in' }} />
        <Stack.Screen name="auth/register" options={{ title: 'Create account' }} />
        <Stack.Screen name="auth/recover" options={{ title: 'Verify / reset' }} />
        <Stack.Screen name="placement" options={{ title: 'Find your level' }} />
        <Stack.Screen name="exams" options={{ title: 'Exam Center' }} />
        <Stack.Screen name="paywall" options={{ title: 'LINGORA Premium' }} />
        <Stack.Screen name="offline" options={{ title: 'Offline & downloads' }} />
        <Stack.Screen name="achievements" options={{ title: 'Achievements' }} />
        <Stack.Screen name="studio/index" options={{ title: 'Personal Learning Studio' }} />
        <Stack.Screen name="studio/notes" options={{ title: 'Notes' }} />
        <Stack.Screen name="studio/decks" options={{ title: 'Flashcard decks' }} />
        <Stack.Screen name="studio/quiz" options={{ title: 'Custom quiz' }} />
        <Stack.Screen name="studio/saved" options={{ title: 'Saved library' }} />
        <Stack.Screen name="studio/review-plan" options={{ title: 'Review plan' }} />
        <Stack.Screen name="studio/text-analysis" options={{ title: 'Text analysis' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      </Stack>
    </>
  );
}

// Error reporting: disabled unless EXPO_PUBLIC_SENTRY_DSN is set
// (src/lib/observability.ts). Safe to call unconditionally.
initObservability();

export default function RootLayout() {
  // One QueryClient for the app lifetime; server state (courses, progress
  // sync) will live here once the backend is connected.
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 60_000 } } }),
  );
  // Restore the SecureStore session (tokens + user) on app start.
  const hydrateAuth = useAuthStore((s) => s.hydrate);
  useEffect(() => { void hydrateAuth(); }, [hydrateAuth]);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RootStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
