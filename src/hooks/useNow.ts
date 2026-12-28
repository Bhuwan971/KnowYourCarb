import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

// The current time for a screen: "12 min ago" and insulin on board stay true on an interval, and
// the clock catches up the moment the screen is shown again or the app comes back. Without that,
// a reading logged on another screen would sit "in the future" and stay hidden until the next tick.
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      const tick = () => setNow(Date.now());
      tick();
      const timer = setInterval(tick, intervalMs);
      const resumed = AppState.addEventListener('change', (state) => {
        if (state === 'active') tick();
      });
      return () => {
        clearInterval(timer);
        resumed.remove();
      };
    }, [intervalMs]),
  );
  return now;
}
