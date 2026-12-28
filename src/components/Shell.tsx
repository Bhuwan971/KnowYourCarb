import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { usePathname, router, Href } from 'expo-router';
import {
  Activity,
  Barcode,
  Camera,
  Droplet,
  Images,
  LucideIcon,
  MessageSquareText,
  NotebookText,
  Plus,
  Search,
  Settings2,
  Sun,
  Syringe,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors as c, fonts as f, radius, shadow } from '../lib/theme';
import { newMeal, tracksGlucose } from '../lib/model';
import { analysisUrl } from '../lib/analysis';
import { Type } from './ui';
import { PressableScale } from './PressableScale';
import { Sheet } from './Sheet';
import { usePhotoActions } from './usePhotoActions';
import { useApp } from '../state/AppProvider';

const tabs: { href: Href; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Today', icon: Sun },
  { href: '/journal', label: 'Journal', icon: NotebookText },
  { href: '/trends', label: 'Trends', icon: Activity },
  { href: '/settings', label: 'Settings', icon: Settings2 },
];

export const TAB_BAR_CLEARANCE = 108;

export function Wordmark({ size = 28, light = false }: { size?: number; light?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline' }} accessibilityLabel="Carbsy">
      <Type
        style={{
          fontFamily: f.displayItalic,
          fontSize: size,
          lineHeight: size * 1.15,
          letterSpacing: -0.6,
          color: light ? c.surface : c.ink,
        }}
      >
        carbsy
      </Type>
      <View
        style={{
          width: size * 0.2,
          height: size * 0.2,
          borderRadius: size,
          backgroundColor: c.lime,
          marginLeft: 3,
          borderWidth: light ? 0 : 1,
          borderColor: c.limeInk,
        }}
      />
    </View>
  );
}

type Action = {
  label: string;
  detail: string;
  icon: LucideIcon;
  tint: string;
  ink: string;
  onPress: () => void;
};

// Everything that can be logged, one tap from any tab.
export function AddSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, setDraft, tap } = useApp();
  const { pick } = usePhotoActions();
  const go = (action: () => void) => () => {
    tap();
    onClose();
    action();
  };
  const glucose: Action[] = tracksGlucose(settings)
    ? [
        {
          label: 'Glucose',
          detail: 'A meter or sensor reading',
          icon: Droplet,
          tint: c.inRangeTint,
          ink: c.inRange,
          onPress: go(() => router.navigate('/glucose')),
        },
        {
          label: 'Insulin',
          detail: 'A bolus or basal dose',
          icon: Syringe,
          tint: c.insulinTint,
          ink: c.insulin,
          onPress: go(() => router.navigate('/insulin')),
        },
      ]
    : [];
  const meal: Action[] = [
    {
      label: 'Snap a meal',
      detail: 'Estimate carbs from a photo',
      icon: Camera,
      tint: c.limeSoft,
      ink: c.limeInk,
      onPress: go(() => router.navigate('/capture')),
    },
    ...(analysisUrl
      ? [
          {
            label: 'Describe it',
            detail: '“2 slices of pizza and a coke”',
            icon: MessageSquareText,
            tint: c.sage,
            ink: c.pine,
            onPress: go(() => router.navigate('/describe')),
          },
          {
            label: 'Scan a barcode',
            detail: 'Packaged food, straight from the label',
            icon: Barcode,
            tint: c.sage,
            ink: c.pine,
            onPress: go(() =>
              router.navigate({ pathname: '/capture', params: { mode: 'barcode' } }),
            ),
          },
        ]
      : []),
    {
      label: 'Search or type',
      detail: 'Find a food or enter carbs yourself',
      icon: Search,
      tint: c.sage,
      ink: c.pine,
      onPress: go(() => {
        setDraft(newMeal());
        router.navigate('/review');
      }),
    },
    {
      label: 'Upload a photo',
      detail: 'Use one from your library',
      icon: Images,
      tint: c.sage,
      ink: c.pine,
      onPress: go(() => void pick()),
    },
  ];
  const row = ({ label, detail, icon: Icon, tint, ink, onPress }: Action) => (
    <PressableScale
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={s.action}
      hoverStyle={{ backgroundColor: c.surfaceAlt }}
    >
      <View style={[s.actionIcon, { backgroundColor: tint }]}>
        <Icon size={20} color={ink} strokeWidth={1.9} />
      </View>
      <View style={{ flex: 1 }}>
        <Type kind="subheading">{label}</Type>
        <Type kind="caption" numberOfLines={1}>
          {detail}
        </Type>
      </View>
    </PressableScale>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Log something">
      {glucose.length > 0 && <View style={s.actionGroup}>{glucose.map(row)}</View>}
      {glucose.length > 0 && (
        <Type kind="eyebrow" style={{ marginTop: 6 }}>
          A meal
        </Type>
      )}
      <View style={s.actionGroup}>{meal.map(row)}</View>
    </Sheet>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const wide = useWindowDimensions().width >= 1000;
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { tap } = useApp();
  const [adding, setAdding] = useState(false);
  const go = (href: Href) => {
    tap();
    router.navigate(href);
  };
  const add = () => {
    tap();
    setAdding(true);
  };
  const item = ({ href, label, icon: Icon }: (typeof tabs)[number], side: boolean) => {
    const active = pathname === href;
    return (
      <Pressable
        key={String(href)}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        aria-selected={active}
        onPress={() => go(href)}
        style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) =>
          side
            ? [
                s.navItem,
                active && { backgroundColor: c.pine },
                hovered && !active && { backgroundColor: c.surfaceAlt },
                pressed && { opacity: 0.75 },
              ]
            : [s.mobileItem, pressed && { opacity: 0.6 }]
        }
      >
        <Icon
          size={side ? 18 : 21}
          color={side ? (active ? c.lime : c.muted) : active ? c.pine : c.faint}
          strokeWidth={active ? 2.1 : 1.8}
        />
        <Type
          style={
            side
              ? {
                  fontSize: 14,
                  fontFamily: active ? f.bold : f.medium,
                  color: active ? c.surface : c.inkSoft,
                }
              : {
                  fontSize: 10.5,
                  lineHeight: 14,
                  fontFamily: active ? f.bold : f.medium,
                  color: active ? c.pine : c.muted,
                }
          }
        >
          {label}
        </Type>
      </Pressable>
    );
  };
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {wide && (
        <View style={s.sidebar}>
          <View style={{ paddingHorizontal: 10 }}>
            <Wordmark size={32} />
          </View>
          <View accessibilityRole="tablist" style={s.navigation}>
            {tabs.map((tab) => item(tab, true))}
          </View>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Log something"
            onPress={add}
            style={s.sideAdd}
            hoverStyle={{ opacity: 0.9 }}
          >
            <Plus size={18} color={c.limeInk} strokeWidth={2.4} />
            <Type style={{ fontFamily: f.bold, fontSize: 14, color: c.limeInk }}>
              Log something
            </Type>
          </PressableScale>
          <View style={{ flex: 1 }} />
          <Type kind="caption" style={{ paddingHorizontal: 10 }}>
            Saved on this device. Carbsy supports your decisions; it doesn’t replace your care team.
          </Type>
        </View>
      )}
      <View style={{ flex: 1 }}>
        {!wide && (
          <View style={s.topbar}>
            <Wordmark size={26} />
          </View>
        )}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            s.content,
            !wide && {
              padding: 18,
              paddingTop: 6,
              paddingBottom: TAB_BAR_CLEARANCE + insets.bottom,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
        {!wide && (
          <View
            pointerEvents="box-none"
            style={[s.mobileNavWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}
          >
            <View accessibilityRole="tablist" style={s.mobileNav}>
              {tabs.slice(0, 2).map((tab) => item(tab, false))}
              <View style={s.fabSlot}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Log something"
                  onPress={add}
                  style={s.fab}
                >
                  <Plus size={26} color={c.limeInk} strokeWidth={2.4} />
                </PressableScale>
              </View>
              {tabs.slice(2).map((tab) => item(tab, false))}
            </View>
          </View>
        )}
      </View>
      <AddSheet open={adding} onClose={() => setAdding(false)} />
    </View>
  );
}

export function PageHeading({
  title,
  subtitle,
  eyebrow,
  action,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  const mobile = useWindowDimensions().width < 600;
  return (
    <View style={[s.heading, mobile && { marginBottom: 18 }]}>
      <View style={{ flex: 1, gap: 6 }}>
        {eyebrow ? <Type kind="eyebrow">{eyebrow}</Type> : null}
        <Type
          kind="title"
          accessibilityRole="header"
          style={mobile ? { fontSize: 32, lineHeight: 36 } : { fontSize: 40, lineHeight: 44 }}
        >
          {title}
        </Type>
        {subtitle && <Type kind="small">{subtitle}</Type>}
      </View>
      {action}
    </View>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        { minHeight: 40, flexDirection: 'row', gap: 4, alignItems: 'center' },
        pressed && { opacity: 0.6 },
      ]}
    >
      <Type
        style={{
          color: c.moss,
          fontSize: 13,
          fontFamily: f.bold,
          textDecorationLine: 'underline',
        }}
      >
        {label}
      </Type>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg, flexDirection: 'row' },
  sidebar: {
    width: 236,
    // The navigation sits on the page itself; no panel, no dividing line.
    backgroundColor: c.bg,
    padding: 18,
    paddingTop: 30,
    paddingBottom: 24,
  },
  navigation: { gap: 4, marginTop: 36 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: radius.pill,
  },
  sideAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: c.lime,
    marginTop: 22,
  },
  topbar: {
    height: 54,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  content: {
    padding: 44,
    paddingTop: 38,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 1180,
    alignSelf: 'center',
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 26,
    gap: 15,
  },
  mobileNavWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  mobileNav: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.surface,
    borderRadius: radius.xxl,
    paddingHorizontal: 6,
    height: 68,
    width: '100%',
    maxWidth: 460,
    ...shadow.float,
  },
  mobileItem: { flex: 1, alignItems: 'center', gap: 4, minHeight: 52, justifyContent: 'center' },
  fabSlot: { width: 76, alignItems: 'center' },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: c.lime,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -22,
    borderWidth: 4,
    borderColor: c.bg,
  },
  actionGroup: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    minHeight: 66,
  },
  actionIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
