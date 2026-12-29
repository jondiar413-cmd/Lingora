import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { darkTheme, lightTheme, type Theme } from '@lingora/design-tokens';
import { useAppStore, type ThemeMode } from '../store/useAppStore';

interface ThemeContextValue {
  theme: Theme;
  /** Resolved mode actually rendered ('system' resolved via useColorScheme). */
  resolvedMode: 'light' | 'dark';
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const themeMode = useAppStore((s) => s.themeMode);
  const setThemeMode = useAppStore((s) => s.setThemeMode);

  const value = useMemo<ThemeContextValue>(() => {
    const resolvedMode: 'light' | 'dark' =
      themeMode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : themeMode;
    return {
      theme: resolvedMode === 'dark' ? darkTheme : lightTheme,
      resolvedMode,
      themeMode,
      setThemeMode,
    };
  }, [themeMode, systemScheme, setThemeMode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
