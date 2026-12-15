import type { AppThemeId } from '../types/form';

export interface ThemePalette {
  id: AppThemeId;
  name: string;
  description: string;
  pageBg: string;
  cardBg: string;
  surfaceBg: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  defaultAccent: string;
  accentText: string;
  isDark: boolean;
}

export const APP_THEMES: Record<AppThemeId, ThemePalette> = {
  daylight: {
    id: 'daylight',
    name: 'Crisp Daylight',
    description: 'Clean white workspace with cool slate structure',
    pageBg: '#F8FAFC',
    cardBg: '#FFFFFF',
    surfaceBg: '#F1F5F9',
    borderColor: '#E2E8F0',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    defaultAccent: '#2563EB',
    accentText: '#FFFFFF',
    isDark: false,
  },
  editorial: {
    id: 'editorial',
    name: 'Editorial Paper',
    description: 'Warm archival paper tone with ink typography',
    pageBg: '#F7F5F0',
    cardBg: '#FFFDF9',
    surfaceBg: '#EFECE4',
    borderColor: '#DDD8CC',
    textPrimary: '#1C1917',
    textSecondary: '#57534E',
    defaultAccent: '#B45309',
    accentText: '#FFFFFF',
    isDark: false,
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight Slate',
    description: 'High-contrast dark surface for focused intake',
    pageBg: '#0B1120',
    cardBg: '#111827',
    surfaceBg: '#1E293B',
    borderColor: '#1F2937',
    textPrimary: '#F8FAFC',
    textSecondary: '#94A3B8',
    defaultAccent: '#38BDF8',
    accentText: '#0B1120',
    isDark: true,
  },
  botanical: {
    id: 'botanical',
    name: 'Botanical Sage',
    description: 'Calm mineral green palette for surveys and workshops',
    pageBg: '#F2F6F4',
    cardBg: '#FFFFFF',
    surfaceBg: '#E6EFEA',
    borderColor: '#D1DFD8',
    textPrimary: '#11241B',
    textSecondary: '#3F594D',
    defaultAccent: '#0F766E',
    accentText: '#FFFFFF',
    isDark: false,
  },
  mimosa: {
    id: 'mimosa',
    name: 'Mimosa Orchid',
    description: 'Light purple-pink frosted glass palette for Persatuan Pendidikan Mimosa',
    pageBg: '#FBF6FD',
    cardBg: 'rgba(255, 255, 255, 0.72)',
    surfaceBg: 'rgba(247, 237, 252, 0.72)',
    borderColor: 'rgba(232, 208, 240, 0.85)',
    textPrimary: '#2A163B',
    textSecondary: '#654D78',
    defaultAccent: '#A23B8A',
    accentText: '#FFFFFF',
    isDark: false,
  },
};

export const ACCENT_SWATCHES = [
  { label: 'Orchid Pink', value: '#A23B8A' },
  { label: 'Cobalt', value: '#2563EB' },
  { label: 'Teal', value: '#0F766E' },
  { label: 'Amber', value: '#B45309' },
  { label: 'Crimson', value: '#BE123C' },
  { label: 'Sky', value: '#0284C7' },
  { label: 'Ink', value: '#0F172A' },
];
