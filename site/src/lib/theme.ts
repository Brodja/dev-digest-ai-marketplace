// Dark by default; light when the user chose it. public/theme-init.js applies the choice before the first paint.
import { useCallback, useState } from 'react';

export type Theme = 'dark' | 'light';
export const THEME_KEY = 'catalog-theme';

const current = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(current);
  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      if (next === 'light') window.localStorage.setItem(THEME_KEY, next);
      else window.localStorage.removeItem(THEME_KEY);
    } catch {
      // storage is blocked: the choice lasts until the page is closed
    }
    setTheme(next);
  }, []);
  return [theme, toggle];
}
