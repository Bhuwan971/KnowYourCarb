import React, { useEffect } from 'react';
import '../safe-area.css';
import { router, Stack, usePathname } from 'expo-router';
import { ActivityIndicator, Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useFonts } from 'expo-font';
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Geist_700Bold } from '@expo-google-fonts/geist/700Bold';
import { GeistMono_400Regular } from '@expo-google-fonts/geist-mono/400Regular';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium';
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif/400Regular_Italic';
import { AppProvider, useApp } from '../state/AppProvider';
import { colors as c, radius, shadow } from '../lib/theme';
import { Wordmark } from '../components/Shell';
import { Button, Type } from '../components/ui';

function Toast() {
  const { toast } = useApp();
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        bottom: 110 + insets.bottom,
        left: 24,
        right: 24,
        alignItems: 'center',
      }}
    >
      <Animated.View
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(180)}
        accessibilityRole="alert"
        style={{
          backgroundColor: c.ink,
          paddingHorizontal: 20,
          paddingVertical: 13,
          borderRadius: radius.pill,
          maxWidth: 440,
          ...shadow.float,
        }}
      >
        <Type style={{ color: c.white, fontSize: 13, lineHeight: 18, textAlign: 'center' }}>
          {toast}
        </Type>
      </Animated.View>
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        flex: 1,
        padding: 30,
        backgroundColor: c.bg,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 20,
      }}
    >
      {children}
    </View>
  );
}

function Routes() {
  const { ready, storageError, retry, settings } = useApp();
  const pathname = usePathname();
  // Setup comes first wherever the app is opened, not only on the home screen.
  const needsSetup = ready && !storageError && !settings.onboarded && pathname !== '/onboarding';
  useEffect(() => {
    if (needsSetup) router.replace('/onboarding');
  }, [needsSetup]);
  if (!ready)
    return (
      <Centered>
        <Wordmark size={44} />
        <ActivityIndicator color={c.pine} />
      </Centered>
    );
  if (storageError)
    return (
      <Centered>
        <Wordmark size={44} />
        <Type style={{ textAlign: 'center', maxWidth: 320 }}>{storageError}</Type>
        <Button label="Retry opening journal" onPress={retry} />
      </Centered>
    );
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(main)" />
        <Stack.Screen name="capture" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="describe" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="review" options={{ animation: 'fade' }} />
        <Stack.Screen name="memory/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="glucose" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="insulin" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="report" options={{ animation: 'slide_from_right' }} />
      </Stack>
      <Toast />
    </>
  );
}

const InsetsProvider = Platform.OS === 'web' ? React.Fragment : SafeAreaProvider;

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    GeistMono_400Regular,
    GeistMono_500Medium,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
  });
  return (
    <InsetsProvider>
      <StatusBar style="dark" />
      {loaded || error ? (
        <AppProvider>
          <Routes />
        </AppProvider>
      ) : (
        // The wordmark needs its typeface: until the fonts arrive, show only the signal dot.
        <Centered>
          <View
            style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.lime }}
            accessibilityLabel="Loading Carbsy"
          />
        </Centered>
      )}
    </InsetsProvider>
  );
}
