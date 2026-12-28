import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageSourcePropType,
  ImageStyle,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
  StyleProp,
  TextStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LucideIcon, Utensils } from 'lucide-react-native';
import { colors as c, fonts as f, gradients, radius, shadow, noOutline } from '../lib/theme';
import { samplePhoto } from '../lib/samples';
import { PressableScale } from './PressableScale';

type Kind =
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'label'
  | 'small'
  | 'eyebrow'
  | 'caption';
export function Type({
  children,
  style,
  kind = 'body',
  ...rest
}: React.ComponentProps<typeof Text> & { kind?: Kind }) {
  return (
    <Text {...rest} style={[styles.text, kind !== 'body' && styles[kind], style]}>
      {children}
    </Text>
  );
}

type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'lime' | 'outline' | 'glass';
const buttonTint: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
  primary: { bg: c.pine, fg: c.surface },
  dark: { bg: c.ink, fg: c.surface },
  lime: { bg: c.lime, fg: c.limeInk },
  secondary: { bg: c.sage, fg: c.pine },
  outline: { bg: c.wash, fg: c.ink },
  ghost: { bg: 'transparent', fg: c.inkSoft },
  // A quiet button for evergreen surfaces.
  glass: { bg: 'rgba(255,252,246,0.1)', fg: c.surface },
  danger: { bg: c.lowTint, fg: c.low },
};
export function Button({
  label,
  onPress,
  icon: Icon,
  variant = 'primary',
  size = 'md',
  disabled = false,
  busy = false,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const tint = buttonTint[variant];
  const off = disabled || busy;
  const height = size === 'lg' ? 58 : size === 'sm' ? 40 : 50;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      onPress={onPress}
      disabled={off}
      hoverStyle={{ opacity: 0.9 }}
      style={[
        styles.button,
        {
          minHeight: height,
          paddingHorizontal: size === 'sm' ? 16 : 24,
          backgroundColor: tint.bg,
        },
        tint.border ? { borderWidth: 1, borderColor: tint.border } : null,
        off && { opacity: 0.4 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={tint.fg} />
      ) : Icon ? (
        <Icon size={size === 'sm' ? 15 : 18} color={tint.fg} strokeWidth={2} />
      ) : null}
      <Type
        style={{
          fontFamily: f.bold,
          color: tint.fg,
          fontSize: size === 'lg' ? 16 : size === 'sm' ? 13 : 15,
          lineHeight: 20,
        }}
      >
        {label}
      </Type>
    </PressableScale>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  style,
  color,
  variant = 'surface',
  size = 44,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  color?: string;
  variant?: 'surface' | 'tonal' | 'dark' | 'glass' | 'plain' | 'primary';
  size?: number;
  disabled?: boolean;
}) {
  const tint =
    color ??
    (variant === 'dark' || variant === 'glass' || variant === 'primary'
      ? c.surface
      : variant === 'tonal'
        ? c.pine
        : c.ink);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      hoverStyle={{ opacity: 0.85 }}
      style={[
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2 },
        variant === 'surface' && { backgroundColor: c.wash },
        variant === 'tonal' && { backgroundColor: c.sage },
        variant === 'dark' && { backgroundColor: 'rgba(255,252,246,0.12)' },
        variant === 'glass' && { backgroundColor: 'rgba(9,22,17,0.42)' },
        variant === 'primary' && { backgroundColor: c.pine },
        variant === 'plain' && { backgroundColor: 'transparent' },
        disabled && { opacity: 0.4 },
        style,
      ]}
    >
      <Icon size={Math.round(size * 0.44)} color={tint} strokeWidth={1.9} />
    </PressableScale>
  );
}

export function Chip({
  children,
  color = c.sage,
  textColor = c.pine,
  icon: Icon,
  style,
}: {
  children: React.ReactNode;
  color?: string;
  textColor?: string;
  icon?: LucideIcon;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.chip, { backgroundColor: color }, style]}>
      {Icon && <Icon size={12} color={textColor} strokeWidth={2.2} />}
      <Type style={[styles.chipText, { color: textColor }]}>{children}</Type>
    </View>
  );
}

export function Field({
  label,
  style,
  inline = false,
  hint,
  suffix,
  ...props
}: TextInputProps & {
  label: string;
  inline?: boolean;
  hint?: string;
  suffix?: string;
  style?: StyleProp<TextStyle>;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 7 }, inline && { flex: 1 }]}>
      <Type kind="label">{label}</Type>
      <View style={[styles.inputWrap, focused && styles.inputFocused]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={c.faint}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={[styles.input, style]}
        />
        {suffix ? (
          <Type numberOfLines={1} style={styles.suffix}>
            {suffix}
          </Type>
        ) : null}
      </View>
      {hint ? <Type kind="caption">{hint}</Type> : null}
    </View>
  );
}

export function FoodPhoto({
  uri,
  source,
  style,
}: {
  uri?: string;
  source?: ImageSourcePropType;
  style?: StyleProp<ViewStyle>;
}) {
  const [failedSource, setFailedSource] = React.useState<ImageSourcePropType | string | null>(null);
  const currentSource = source || uri || null;
  const failed = failedSource !== null && failedSource === currentSource;
  if ((!uri && !source) || failed)
    return (
      <LinearGradient
        colors={[...gradients.purpleSoft]}
        style={[{ alignItems: 'center', justifyContent: 'center', gap: 6 }, style]}
      >
        <Utensils size={22} color={c.moss} strokeWidth={1.6} />
        <Type kind="caption" style={{ color: c.moss }}>
          {failed ? 'Photo unavailable' : 'No photo'}
        </Type>
      </LinearGradient>
    );
  return (
    <Image
      onError={() => setFailedSource(currentSource)}
      source={source || (uri?.startsWith('sample:') ? samplePhoto(uri) : { uri })}
      style={[style as StyleProp<ImageStyle>, { width: '100%', height: '100%' }]}
      resizeMode="cover"
      accessibilityLabel="Food photo"
    />
  );
}

// A borderless panel of lighter paper for grouped content; the evergreen tone is for the one hero
// per screen.
export function Card({
  children,
  style,
  tone = 'surface',
  padding = 20,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'surface' | 'tonal' | 'dark' | 'flat';
  padding?: number;
}) {
  return (
    <View
      style={[
        styles.card,
        { padding },
        tone === 'surface' && { backgroundColor: c.surface },
        tone === 'tonal' && { backgroundColor: c.sage },
        tone === 'dark' && { backgroundColor: c.pine },
        tone === 'flat' && { backgroundColor: c.surfaceAlt },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({
  title,
  subtitle,
  action,
  style,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.sectionTitle, style]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Type kind="heading" accessibilityRole="header" aria-level={2}>
          {title}
        </Type>
        {subtitle ? <Type kind="small">{subtitle}</Type> : null}
      </View>
      {action}
    </View>
  );
}

// A compact switcher for a handful of mutually exclusive options.
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  dark = false,
  stretch = false,
}: {
  options: { key: K; label: string; icon?: LucideIcon }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  dark?: boolean;
  stretch?: boolean;
}) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={[
        styles.segmented,
        dark && { backgroundColor: 'rgba(255,252,246,0.1)' },
        stretch && { alignSelf: 'stretch' },
      ]}
    >
      {options.map(({ key, label: text, icon: Icon }) => {
        const active = key === value;
        const fg = active ? (dark ? c.limeInk : c.ink) : dark ? c.pineMuted : c.muted;
        return (
          <PressableScale
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            // React Native Web drops accessibilityState; the aria prop is what reaches the page.
            aria-selected={active}
            accessibilityLabel={text}
            onPress={() => onChange(key)}
            style={[
              styles.segment,
              stretch && { flex: 1, paddingHorizontal: 6 },
              active && { backgroundColor: dark ? c.lime : c.surface, ...shadow.soft },
            ]}
          >
            {Icon && <Icon size={14} strokeWidth={2.2} color={fg} />}
            <Type numberOfLines={1} style={{ fontSize: 13, fontFamily: f.bold, color: fg }}>
              {text}
            </Type>
          </PressableScale>
        );
      })}
    </View>
  );
}

// A selectable pill, for choosing one of several short options.
export function Choice({
  label,
  selected,
  onPress,
  icon: Icon,
  dark = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: LucideIcon;
  dark?: boolean;
}) {
  const fg = selected ? (dark ? c.limeInk : c.surface) : dark ? c.surface : c.inkSoft;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      aria-pressed={selected}
      onPress={onPress}
      style={[
        styles.choice,
        dark && { backgroundColor: c.washDark },
        selected && { backgroundColor: dark ? c.lime : c.pine },
      ]}
    >
      {Icon && <Icon size={14} color={fg} strokeWidth={2} />}
      <Type style={{ fontSize: 13, lineHeight: 18, fontFamily: f.bold, color: fg }}>{label}</Type>
    </PressableScale>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: 1, backgroundColor: c.lineSoft }, style]} />;
}

const styles = StyleSheet.create({
  text: { fontFamily: f.regular, color: c.ink, fontSize: 15, lineHeight: 22 },
  display: { fontFamily: f.display, fontSize: 56, lineHeight: 58, letterSpacing: -1.2 },
  title: { fontFamily: f.display, fontSize: 34, lineHeight: 38, letterSpacing: -0.6 },
  heading: { fontFamily: f.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.3 },
  subheading: { fontFamily: f.bold, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: f.bold, fontSize: 13, lineHeight: 18, color: c.inkSoft },
  small: { color: c.muted, fontSize: 13, lineHeight: 19 },
  caption: { color: c.muted, fontSize: 12, lineHeight: 17 },
  eyebrow: {
    fontFamily: f.mono,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.1,
    color: c.muted,
    textTransform: 'uppercase',
  },
  button: {
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
    overflow: 'hidden',
  },
  iconButton: { justifyContent: 'center', alignItems: 'center' },
  chip: {
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  chipText: { fontFamily: f.mono, fontSize: 10, lineHeight: 14, letterSpacing: 0.6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    backgroundColor: c.wash,
    // No outline at rest; the ring appears only to show where typing will go.
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: radius.md,
  },
  inputFocused: { borderColor: c.pine, backgroundColor: c.white },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontFamily: f.medium,
    fontSize: 15,
    color: c.ink,
    // The wrapper draws the focus ring; the browser's own outline would double it.
    ...noOutline,
  },
  suffix: { paddingRight: 15, color: c.muted, fontSize: 13, fontFamily: f.medium, flexShrink: 0 },
  card: { borderRadius: radius.lg },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: c.surfaceAlt,
    borderRadius: radius.pill,
    padding: 4,
    gap: 2,
    alignSelf: 'center',
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 36,
    borderRadius: radius.pill,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: c.wash,
  },
});
