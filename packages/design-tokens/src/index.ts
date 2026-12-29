// LINGORA Premium Hybrid design tokens — single source of truth for mobile + CMS.
// Two layers (adopted from installed design skills): core palette -> semantic light/dark themes below.
// Components bind to semantic theme tokens, never raw palette values. Touch targets >= 44pt; body contrast >= 4.5:1.
export const palette = {
  deepNavy: '#0B1026', navy800: '#141B3D', electricPurple: '#7C3AED', purple400: '#A78BFA',
  cyanBlue: '#06B6D4', cyan300: '#67E8F9', white: '#FFFFFF', softGray: '#F1F5F9',
  gray400: '#94A3B8', gray600: '#475569', success: '#16A34A', warning: '#D97706', danger: '#DC2626',
} as const;
export const spacing = { xs: 4, sm: 8, base: 12, md: 16, lg: 24, xl: 32, xxl: 48 } as const; // spacing scale only; snap off-scale values
export const radius = { sm: 8, md: 14, lg: 20, pill: 999 } as const;
export const typography = {
  fontFamily: { latin: 'Inter', rtl: 'Vazirmatn' }, // load via expo-font; fall back to system
  sizes: { caption: 12, body: 16, subtitle: 18, title: 24, display: 32 },
  weights: { regular: '400', medium: '500', semibold: '600', bold: '700' },
} as const;
export const motion = { fast: 150, normal: 250, slow: 400 } as const; // ms; respect reduced-motion
/** Minimum interactive target size (pt/dp). WCAG 2.5.8 AA is 24px; Apple HIG / Material guidance is 44/48 — LINGORA standardises on 44 minimum, 48 preferred for primary actions. */
export const touchTarget = { min: 44, preferred: 48 } as const;
export interface Theme { mode: 'light' | 'dark'; background: string; surface: string; text: string; textMuted: string; primary: string; accent: string; border: string; }
export const lightTheme: Theme = { mode:'light', background: palette.softGray, surface: palette.white, text: palette.deepNavy, textMuted: palette.gray600, primary: palette.electricPurple, accent: palette.cyanBlue, border: '#E2E8F0' };
export const darkTheme: Theme = { mode:'dark', background: palette.deepNavy, surface: palette.navy800, text: palette.white, textMuted: palette.gray400, primary: palette.purple400, accent: palette.cyan300, border: '#26305C' };
export type ThemeMode = 'light' | 'dark' | 'system';
/** Resolve a user theme preference to a concrete theme. 'system' follows the OS scheme, defaulting to light when unknown. */
export function themeForMode(mode: ThemeMode, systemPrefersDark?: boolean | null): Theme {
  if (mode === 'dark') return darkTheme;
  if (mode === 'light') return lightTheme;
  return systemPrefersDark ? darkTheme : lightTheme;
}
