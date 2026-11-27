/**
 * Lightweight bilingual layer (Milestone 1 · T3).
 *
 * No i18n dependency: a React context for components plus module-level
 * `getLocale()` / `tr()` helpers for non-React modules (`api.ts`,
 * `documentImport.ts`). English is the strict default — a visitor only gets
 * Chinese when `localStorage['hh.locale'] === 'zh'`.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Locale = 'en' | 'zh';

export const LOCALE_STORAGE_KEY = 'hh.locale';

const DOC_TITLE: Record<Locale, string> = {
  en: 'HalfHalf — Automated PDF Layout Solver & AI Document Compression Studio',
  zh: 'HalfHalf — 自动 PDF 排版求解器与 AI 文档压缩工作台',
};

function readStoredLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY) === 'zh' ? 'zh' : 'en';
  } catch {
    // Private mode / storage disabled: fall back to the English default.
    return 'en';
  }
}

let currentLocale: Locale = readStoredLocale();

/** Current locale for non-React callers. Defaults to `'en'`. */
export function getLocale(): Locale {
  return currentLocale;
}

/** Translate outside React: `tr('English copy', '中文文案')`. */
export function tr(en: string, zh: string): string {
  return currentLocale === 'zh' ? zh : en;
}

function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  document.title = DOC_TITLE[locale];
}

// Keep <html lang> and the tab title in sync with the initial locale.
applyDocumentLocale(currentLocale);

export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (en: string, zh: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => currentLocale);

  const setLocale = useCallback((next: Locale) => {
    currentLocale = next;
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* storage unavailable: locale stays session-only */
    }
  }, []);

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (en: string, zh: string) => (locale === 'zh' ? zh : en),
    }),
    [locale, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Bilingual accessor. Falls back to the module-level locale outside a provider. */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  return {
    locale: currentLocale,
    setLocale: (next: Locale) => {
      currentLocale = next;
      applyDocumentLocale(next);
    },
    t: (en: string, zh: string) => (currentLocale === 'zh' ? zh : en),
  };
}
