import { Platform } from 'react-native';
import type { ViewStyle } from 'react-native';
import type { Zone } from './glucose.ts';

// Warm paper, deep evergreen and one lime signal. Colour is reserved for meaning: glucose zones
// (in range, high, low) and insulin each own a hue, so a glance at any screen reads as data.
const palette = {
  // Surfaces
  bg: '#F4EFE6',
  surface: '#FFFCF6',
  surfaceAlt: '#ECE6DA',
  line: '#DDD5C5',
  lineSoft: '#E9E2D4',
  white: '#FFFFFF',
  // A wash of ink for fields, chips and quiet buttons: it reads on paper and on a panel alike,
  // so nothing needs an outline to be seen.
  wash: 'rgba(19,32,26,0.055)',
  washDark: 'rgba(255,252,246,0.08)',
  // Ink
  ink: '#13201A',
  inkSoft: '#35443C',
  muted: '#6B766E',
  faint: '#A7AEA4',
  // Brand
  pine: '#0E2B22',
  pineSoft: '#1A3F33',
  pineLine: 'rgba(255,252,246,0.12)',
  pineMuted: 'rgba(255,252,246,0.62)',
  moss: '#2E6B55',
  sage: '#E1EADB',
  sageDeep: '#CBD9C3',
  lime: '#CDEB5A',
  limeInk: '#2C3D07',
  limeSoft: '#EEF6CB',
  // Glucose zones: ink for text on paper, tint for fills, glow for marks on evergreen.
  inRange: '#1E7B57',
  inRangeTint: '#DAF0E2',
  inRangeGlow: '#8FE3B5',
  high: '#8A5600',
  highTint: '#FAEAC7',
  highGlow: '#FFC65C',
  veryHigh: '#B5470F',
  veryHighTint: '#FBDCC8',
  veryHighGlow: '#FF9A5C',
  low: '#B3261E',
  lowTint: '#FADBD5',
  lowGlow: '#FF8A7A',
  veryLow: '#8F1D1D',
  veryLowTint: '#F6C9C4',
  veryLowGlow: '#FF6B6B',
  // Insulin
  insulin: '#4654C8',
  insulinTint: '#E3E6FB',
  insulinGlow: '#A9B4FF',
};

export const colors = {
  ...palette,
  error: palette.low,
  // Names kept from the first design so older components stay coherent while they are restyled.
  purple: palette.pine,
  purpleDeep: palette.pine,
  purpleGlow: palette.moss,
  lavender: palette.sage,
  lavenderDeep: palette.sageDeep,
  butter: palette.highTint,
  butterInk: palette.high,
  pink: palette.lowTint,
  pinkInk: palette.low,
  night: palette.pine,
  nightSoft: palette.pineSoft,
  nightLine: palette.pineLine,
};

export const fonts = {
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  bold: 'Geist_600SemiBold',
  heavy: 'Geist_700Bold',
  display: 'InstrumentSerif_400Regular',
  displayBold: 'InstrumentSerif_400Regular',
  displayItalic: 'InstrumentSerif_400Regular_Italic',
  mono: 'GeistMono_500Medium',
  monoRegular: 'GeistMono_400Regular',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 26, xxl: 32, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const gradients = {
  pine: ['#163D31', '#0B231C'] as const,
  purple: ['#163D31', '#0B231C'] as const,
  purpleSoft: ['#E8EFE2', '#D5E1CD'] as const,
  night: ['#163D31', '#0B231C'] as const,
  lime: ['#DCF47C', '#C4E44B'] as const,
  photoTop: ['rgba(9,22,17,0.5)', 'rgba(9,22,17,0)'] as const,
  photoBottom: ['rgba(9,22,17,0)', 'rgba(9,22,17,0.82)'] as const,
};

// Nothing is outlined: panels are told apart by tone and space. Elevation is for things that
// float over content.
export const shadow = {
  soft: { boxShadow: '0 1px 2px rgba(19,32,26,0.04)' } as ViewStyle,
  card: { boxShadow: '0 1px 2px rgba(19,32,26,0.04), 0 8px 24px rgba(19,32,26,0.04)' } as ViewStyle,
  float: { boxShadow: '0 12px 32px rgba(19,32,26,0.14)' } as ViewStyle,
  // A bar pinned to the bottom of a scrolling page.
  rise: { boxShadow: '0 -10px 28px rgba(19,32,26,0.06)' } as ViewStyle,
  purple: { boxShadow: '0 6px 18px rgba(14,43,34,0.22)' } as ViewStyle,
  lime: { boxShadow: '0 6px 18px rgba(162,196,40,0.35)' } as ViewStyle,
};

// ink: text on paper or on the tint. tint: soft fill. mark: chart marks on paper. glow: marks and
// numerals on evergreen. The mark and glow sets were checked for colour-blind separation
// (red, green and gold differ in lightness as well as hue); charts also vary marker shape by zone.
export const zoneColors: Record<Zone, { ink: string; tint: string; mark: string; glow: string }> = {
  veryLow: {
    ink: palette.veryLow,
    tint: palette.veryLowTint,
    mark: '#7F1512',
    glow: palette.veryLowGlow,
  },
  low: { ink: palette.low, tint: palette.lowTint, mark: '#B8261F', glow: palette.lowGlow },
  inRange: {
    ink: palette.inRange,
    tint: palette.inRangeTint,
    mark: '#35A878',
    glow: palette.inRangeGlow,
  },
  high: { ink: palette.high, tint: palette.highTint, mark: '#E2A100', glow: palette.highGlow },
  veryHigh: {
    ink: palette.veryHigh,
    tint: palette.veryHighTint,
    mark: '#D9661A',
    glow: palette.veryHighGlow,
  },
};

// Text inputs draw their own focus state. Browsers paint an `auto` outline whatever its width,
// so it has to be switched off by style, which React Native's types don't know about.
export const noOutline: object = Platform.OS === 'web' ? { outlineStyle: 'none' } : {};
