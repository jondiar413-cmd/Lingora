import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { CefrLevel, PlanId } from '@lingora/shared';
import type { Locale } from '../i18n';

export type ThemeMode = 'system' | 'light' | 'dark';
export type Skill = 'grammar' | 'vocabulary' | 'listening' | 'reading' | 'speaking' | 'writing';

interface AppState {
  themeMode: ThemeMode;
  locale: Locale;
  plan: PlanId;
  completedLessonIds: string[];
  /** ISO dates (YYYY-MM-DD) with learning activity; feeds calculateStreak. */
  activeDates: string[];
  dailyGoalMinutes: number;
  minutesToday: number;
  xp: number;
  /** 0..1 mastery per skill (seed values until real assessment data lands). */
  skillProgress: Record<Skill, number>;
  /** Self-assessed starting CEFR level from the placement entry screen.
   *  Null until chosen; a scored placement test is not connected yet. */
  placementLevel: CefrLevel | null;
  setPlacementLevel: (level: CefrLevel | null) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setLocale: (locale: Locale) => void;
  setPlan: (plan: PlanId) => void;
  completeLesson: (lessonId: string, minutes: number) => void;
  addXp: (amount: number) => void;
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

// Small persisted state via SecureStore (native). Web has no SecureStore,
// so fall back to in-memory there. Large/offline content belongs in
// expo-sqlite later — not in this key-value store.
const secureStorage: StateStorage = {
  getItem: async (name) =>
    Platform.OS === 'web' ? null : SecureStore.getItemAsync(name),
  setItem: async (name, value) => {
    if (Platform.OS !== 'web') await SecureStore.setItemAsync(name, value);
  },
  removeItem: async (name) => {
    if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(name);
  },
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      themeMode: 'system',
      locale: 'en',
      plan: 'free',
      completedLessonIds: [],
      // DEV seed so the streak UI is demonstrable before backend sync exists.
      activeDates: [isoDaysAgo(2), isoDaysAgo(1), isoDaysAgo(0)],
      dailyGoalMinutes: 15,
      minutesToday: 6,
      xp: 120,
      skillProgress: {
        grammar: 0.45, vocabulary: 0.6, listening: 0.3,
        reading: 0.52, speaking: 0.25, writing: 0.38,
      },
      placementLevel: null,
      setPlacementLevel: (placementLevel) => set({ placementLevel }),
      setThemeMode: (themeMode) => set({ themeMode }),
      setLocale: (locale) => set({ locale }),
      setPlan: (plan) => set({ plan }),
      completeLesson: (lessonId, minutes) =>
        set((s) => {
          const today = isoDaysAgo(0);
          return {
            completedLessonIds: s.completedLessonIds.includes(lessonId)
              ? s.completedLessonIds
              : [...s.completedLessonIds, lessonId],
            activeDates: s.activeDates.includes(today)
              ? s.activeDates
              : [...s.activeDates, today],
            minutesToday: s.minutesToday + minutes,
            xp: s.xp + 20,
          };
        }),
      addXp: (amount) => set((s) => ({ xp: s.xp + amount })),
    }),
    {
      name: 'lingora-app-store',
      storage: createJSONStorage(() => secureStorage),
      partialize: (s) => ({
        themeMode: s.themeMode, locale: s.locale, plan: s.plan,
        completedLessonIds: s.completedLessonIds, activeDates: s.activeDates,
        dailyGoalMinutes: s.dailyGoalMinutes, minutesToday: s.minutesToday,
        xp: s.xp, skillProgress: s.skillProgress,
        placementLevel: s.placementLevel,
      }),
    },
  ),
);
