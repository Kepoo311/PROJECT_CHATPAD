import 'expo-sqlite/localStorage/install';
import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ChatPadPalette {
  isDark: boolean;
  bgCanvas: string;
  bgSidebar: string;
  bgSurface: string;
  bgSubtle: string;
  borderDefault: string;
  borderStrong: string;
  inkPrimary: string;
  inkSecondary: string;
  accentPrimary: string;
  accentSoft: string;
  accentInk: string;
  urgentInk: string;
  urgentBg: string;
  urgentBorder: string;
  ideaInk: string;
  ideaBg: string;
  ideaBorder: string;
  todoCardBg: string;
  todoCardBorder: string;
  todoTrackBg: string;
  todoFillBg: string;
  codeBg: string;
  codeHeaderBg: string;
  codeBorder: string;
  codeInk: string;
}

// Identical verified WCAG AA (>= 4.5:1) tokens to Desktop DESIGN.md
export const LIGHT_PALETTE: ChatPadPalette = {
  isDark: false,
  bgCanvas: '#f6f5f0',
  bgSidebar: '#efece4',
  bgSurface: '#ffffff',
  bgSubtle: '#e7e3d8',
  borderDefault: '#d5d0c3',
  borderStrong: '#b8b1a1',
  inkPrimary: '#171a17',
  inkSecondary: '#464e46',
  accentPrimary: '#14634a',
  accentSoft: '#dff0ea',
  accentInk: '#0c4130',
  urgentInk: '#b42318',
  urgentBg: '#fef3f2',
  urgentBorder: '#fecdca',
  ideaInk: '#854d00',
  ideaBg: '#fff8eb',
  ideaBorder: '#f5d08a',
  todoCardBg: '#e9f4ef',
  todoCardBorder: '#b5ddd0',
  todoTrackBg: '#cbe4db',
  todoFillBg: '#14634a',
  codeBg: '#141918',
  codeHeaderBg: '#1c2422',
  codeBorder: '#2c3634',
  codeInk: '#e6ecea',
};

export const DARK_PALETTE: ChatPadPalette = {
  isDark: true,
  bgCanvas: '#121615',
  bgSidebar: '#161b19',
  bgSurface: '#1b211f',
  bgSubtle: '#232b28',
  borderDefault: '#2c3633',
  borderStrong: '#3f4d48',
  inkPrimary: '#ecf0ee',
  inkSecondary: '#a6b3ad',
  accentPrimary: '#16795b',
  accentSoft: '#17382e',
  accentInk: '#8ce5c7',
  urgentInk: '#fda29b',
  urgentBg: '#351614',
  urgentBorder: '#7a271a',
  ideaInk: '#f7c164',
  ideaBg: '#30230d',
  ideaBorder: '#694812',
  todoCardBg: '#133328',
  todoCardBorder: '#245846',
  todoTrackBg: '#214b3c',
  todoFillBg: '#2dc08f',
  codeBg: '#141918',
  codeHeaderBg: '#1c2422',
  codeBorder: '#2c3634',
  codeInk: '#e6ecea',
};

const THEME_PREF_KEY = 'chatpad.mobile.theme_pref';
const themeListeners = new Set<() => void>();

function getStoredThemePref(): ThemePreference {
  try {
    const val = localStorage.getItem(THEME_PREF_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    // Default to system
  }
  return 'system';
}

export function setStoredThemePref(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_PREF_KEY, pref);
  } catch {
    // Ignore storage write error
  }
  themeListeners.forEach((fn) => fn());
}

export function useChatPadTheme(): {
  palette: ChatPadPalette;
  preference: ThemePreference;
  toggleTheme: () => void;
} {
  const systemScheme = useColorScheme();
  const preference = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    getStoredThemePref,
  );

  const resolvedDark =
    preference === 'system' ? systemScheme === 'dark' : preference === 'dark';

  return {
    palette: resolvedDark ? DARK_PALETTE : LIGHT_PALETTE,
    preference,
    toggleTheme: () => setStoredThemePref(resolvedDark ? 'light' : 'dark'),
  };
}
