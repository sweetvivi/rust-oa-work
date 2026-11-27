import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemeAccent = 'blue' | 'violet' | 'teal' | 'rose' | 'orange';

export const THEME_ACCENTS: Record<ThemeAccent, {
  label: string;
  light: string;
  dark: string;
}> = {
  blue: { label: '海蓝', light: '#1677ff', dark: '#4096ff' },
  violet: { label: '鸢尾紫', light: '#7c3aed', dark: '#9b6cff' },
  teal: { label: '青绿色', light: '#0f8f83', dark: '#2dc9b7' },
  rose: { label: '玫瑰红', light: '#d92d5f', dark: '#f45b8d' },
  orange: { label: '暖橙色', light: '#d95f0e', dark: '#ff8a3d' },
};

interface ThemeState {
  mode: ThemeMode;
  accent: ThemeAccent;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: ThemeAccent) => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: 'system',
      accent: 'blue',
      setMode: (mode) => set({ mode }),
      setAccent: (accent) => set({ accent }),
    }),
    { name: 'rust_oa_theme' },
  ),
);
