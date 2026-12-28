import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { colors as c, shadow } from '../lib/theme';
import { IconButton, Type } from './ui';

export const closeScreen = () => (router.canGoBack() ? router.back() : router.replace('/'));

// The page behind every focused task (log a reading, log a dose): a quiet bar, one column, and
// the action that finishes the task pinned where the thumb is.
export function Frame({
  title,
  children,
  footer,
  onClose = closeScreen,
  trailing,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose?: () => void;
  trailing?: React.ReactNode;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={s.top}>
          <IconButton label="Close" icon={X} onPress={onClose} />
          <Type kind="eyebrow" accessibilityRole="header" style={{ fontSize: 11.5 }}>
            {title}
          </Type>
          <View style={{ minWidth: 44, alignItems: 'flex-end' }}>{trailing}</View>
        </View>
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        {footer ? (
          <View style={s.footerWrap}>
            <View style={s.footer}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  content: {
    padding: 20,
    paddingTop: 8,
    paddingBottom: 32,
    gap: 24,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  footerWrap: { backgroundColor: c.bg, ...shadow.rise },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
});
