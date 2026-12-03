'use client';

import { useTheme } from 'next-themes';
import { lightColors, darkColors } from '../styles/theme';

export function useThemeColors() {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === 'dark' ? darkColors : lightColors;
}
