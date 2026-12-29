/**
 * Minimal ambient declaration so `process.env.EXPO_PUBLIC_*` typechecks
 * without pulling @types/node into the React Native app. Expo inlines
 * EXPO_PUBLIC_* values at bundle time; no other env access is allowed.
 */
declare const process: {
  env: Record<string, string | undefined>;
};
