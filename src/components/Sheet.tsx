import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { X } from 'lucide-react-native';
import { colors as c, radius, shadow } from '../lib/theme';
import { IconButton, Type } from './ui';

// A panel over the current screen: rises from the bottom on phones, floats centred on wide screens.
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 700;
  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[s.root, wide && { justifyContent: 'center', alignItems: 'center' }]}>
        <Animated.View entering={FadeIn.duration(160)} style={StyleSheet.absoluteFill}>
          <Pressable
            accessibilityLabel="Close"
            accessibilityRole="button"
            onPress={onClose}
            style={s.backdrop}
          />
        </Animated.View>
        <Animated.View
          entering={SlideInDown.duration(260)}
          accessibilityViewIsModal
          style={[
            s.panel,
            wide ? s.panelWide : { paddingBottom: Math.max(insets.bottom, 16) },
            { maxHeight: height * 0.88 },
          ]}
        >
          {!wide && <View style={s.grabber} />}
          <View style={s.head}>
            <View style={{ flex: 1, gap: 2 }}>
              <Type kind="heading" accessibilityRole="header" aria-level={2}>
                {title}
              </Type>
              {subtitle ? <Type kind="small">{subtitle}</Type> : null}
            </View>
            <IconButton icon={X} label="Close" onPress={onClose} variant="tonal" size={38} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 12 }}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: 'rgba(9,22,17,0.46)' },
  panel: {
    backgroundColor: c.bg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingTop: 10,
    ...shadow.float,
  },
  panelWide: { width: 520, borderRadius: radius.xxl, paddingBottom: 20, paddingTop: 18 },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.line,
    marginBottom: 6,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 14,
  },
});
