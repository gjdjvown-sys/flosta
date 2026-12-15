import { useEffect, useState } from 'react';

export type Language = 'ar' | 'en';

export interface AppPreferences {
  isDark: boolean;
  toggleTheme: () => void;
  lang: Language;
  toggleLang: () => void;
  tr: (arText: string, enText: string) => string;
}

const THEME_KEY = 'flosta_theme_dark';
const LANG_KEY = 'flosta_lang';

export function useAppPreferences(): AppPreferences {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored !== null) return stored === 'true';
    } catch {
      // Ignore
    }
    return true; // Default dark mode
  });

  const [lang, setLang] = useState<Language>(() => {
    try {
      const stored = localStorage.getItem(LANG_KEY);
      if (stored === 'ar' || stored === 'en') return stored;
    } catch {
      // Ignore
    }
    return 'ar'; // Default Arabic
  });

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, String(isDark));
    } catch {
      // Ignore
    }
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      if (isDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Ignore
    }
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      root.setAttribute('lang', lang);
    }
  }, [lang]);

  const toggleTheme = () => {
    setIsDark((prev) => !prev);
  };

  const toggleLang = () => {
    setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
  };

  const tr = (arText: string, enText: string): string => {
    return lang === 'ar' ? arText : enText;
  };

  return {
    isDark,
    toggleTheme,
    lang,
    toggleLang,
    tr,
  };
}
