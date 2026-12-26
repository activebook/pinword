import type { ThemeMode } from '../core/schema';

export type ResolvedTheme = 'dark' | 'light';

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function getShortcutLabels(): { readonly selectArea: string; readonly videoFrame: string } {
  const isMac =
    typeof navigator !== 'undefined' &&
    (/mac/i.test(navigator.platform || '') || /mac os x/i.test(navigator.userAgent || ''));
  return isMac
    ? { selectArea: '⌥⇧L', videoFrame: '⌥⇧V' }
    : { selectArea: 'Alt+Shift+L', videoFrame: 'Alt+Shift+V' };
}
