import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  Meal,
  Settings,
  defaultSettings,
  isMeal,
  normalizeSettings,
  validateMeal,
} from '../lib/model';
import { GlucoseReading, isReading } from '../lib/glucose';
import { InsulinDose, isDose } from '../lib/insulin';
import { isDemoId } from '../lib/demo';
import { keepPhoto, removePhoto } from '../lib/photos';

// The key keeps its first name so journals saved by earlier versions open in place.
const KEY = 'carbsy.journal.v1';
const VERSION = 2;
export type Store = {
  meals: Meal[];
  settings: Settings;
  readings: GlucoseReading[];
  doses: InsulinDose[];
};
export type Backup = { meals: Meal[]; readings: GlucoseReading[]; doses: InsulinDose[] };
type AppState = Store & {
  ready: boolean;
  storageError: string | null;
  draft: Meal | null;
  setDraft: (meal: Meal | null) => void;
  saveMeal: (
    meal: Meal,
    extras?: { reading?: GlucoseReading; dose?: InsulinDose },
  ) => Promise<void>;
  deleteMeal: (id: string) => Promise<void>;
  saveReading: (reading: GlucoseReading) => Promise<void>;
  deleteReading: (id: string) => Promise<void>;
  saveDose: (dose: InsulinDose) => Promise<void>;
  deleteDose: (id: string) => Promise<void>;
  // Adds entries from a backup or an import, skipping ones already present.
  mergeEntries: (backup: Partial<Backup>) => Promise<{ added: number }>;
  // Removes the made-up exploration data and nothing else.
  removeDemo: () => Promise<void>;
  eraseAll: () => Promise<void>;
  updateSettings: (settings: Settings) => Promise<void>;
  toast: string | null;
  notify: (message: string) => void;
  tap: () => void;
  retry: () => void;
};
const Context = createContext<AppState | null>(null);
const newestFirst = <T extends { at: string }>(items: T[]) =>
  [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
const upsert = <T extends { id: string; at: string }>(items: T[], item: T) =>
  newestFirst([item, ...items.filter((i) => i.id !== item.id)]);
const empty: Store = { meals: [], settings: defaultSettings, readings: [], doses: [] };

// Reads a saved journal of any version. Throws rather than dropping anything it can't read.
export function parseStore(raw: string): Store {
  const value = JSON.parse(raw);
  if (
    ![1, VERSION].includes(value.version) ||
    !Array.isArray(value.meals) ||
    !value.meals.every(isMeal)
  )
    throw new Error('Unreadable journal');
  const settings = normalizeSettings(value.settings);
  if (!settings) throw new Error('Unreadable settings');
  const readings = value.readings ?? [];
  const doses = value.doses ?? [];
  if (!Array.isArray(readings) || !readings.every(isReading))
    throw new Error('Unreadable readings');
  if (!Array.isArray(doses) || !doses.every(isDose)) throw new Error('Unreadable doses');
  return {
    meals: value.meals,
    settings,
    readings: newestFirst(readings),
    doses: newestFirst(doses),
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store>(empty);
  const storeRef = useRef(store);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Meal | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const load = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        storeRef.current = parseStore(raw);
        setStore(storeRef.current);
      }
      setStorageError(null);
    } catch {
      setStorageError(
        'Your journal couldn’t be opened. Your saved data has been kept. Please retry.',
      );
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => {
    void load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);
  const notify = useCallback((message: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  const commit = useCallback(
    (transform: (s: Store) => Promise<Store> | Store) => {
      const job = queue.current
        .catch(() => {})
        .then(async () => {
          if (storageError || !ready)
            throw new Error('Please reopen your journal before making changes.');
          const next = await transform(storeRef.current);
          try {
            await AsyncStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...next }));
          } catch {
            throw new Error(
              'This device is out of space for the journal. Remove a few meals with photos and try again.',
            );
          }
          storeRef.current = next;
          setStore(next);
        });
      queue.current = job;
      return job;
    },
    [ready, storageError],
  );
  const success = useCallback(() => {
    if (storeRef.current.settings.haptics && Platform.OS !== 'web')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  const saveMeal = useCallback(
    async (meal: Meal, extras: { reading?: GlucoseReading; dose?: InsulinDose } = {}) => {
      const problem = validateMeal(meal);
      if (problem) throw new Error(problem);
      if (extras.reading && !isReading(extras.reading)) throw new Error('Check the glucose value.');
      if (extras.dose && !isDose(extras.dose)) throw new Error('Check the insulin dose.');
      let persisted: string | undefined;
      try {
        await commit(async (current) => {
          persisted = await keepPhoto(meal.photo, meal.id);
          const saved = { ...meal, title: meal.title.trim(), photo: persisted, reviewed: true };
          return {
            ...current,
            meals: [saved, ...current.meals.filter((m) => m.id !== meal.id)].sort(
              (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
            ),
            readings: extras.reading ? upsert(current.readings, extras.reading) : current.readings,
            doses: extras.dose ? upsert(current.doses, extras.dose) : current.doses,
          };
        });
      } catch (error) {
        if (persisted !== meal.photo && !storeRef.current.meals.some((m) => m.photo === persisted))
          removePhoto(persisted);
        throw error;
      }
      success();
    },
    [commit, success],
  );
  const deleteMeal = useCallback(
    async (id: string) => {
      const photo = storeRef.current.meals.find((m) => m.id === id)?.photo;
      await commit((current) => ({
        ...current,
        meals: current.meals.filter((m) => m.id !== id),
        // Readings and doses are records in their own right; they only lose the link.
        readings: current.readings.map((r) => (r.mealId === id ? { ...r, mealId: undefined } : r)),
        doses: current.doses.map((d) => (d.mealId === id ? { ...d, mealId: undefined } : d)),
      }));
      removePhoto(photo);
    },
    [commit],
  );
  const saveReading = useCallback(
    async (reading: GlucoseReading) => {
      if (!isReading(reading)) throw new Error('Check the glucose value.');
      await commit((current) => ({ ...current, readings: upsert(current.readings, reading) }));
      success();
    },
    [commit, success],
  );
  const deleteReading = useCallback(
    (id: string) =>
      commit((current) => ({ ...current, readings: current.readings.filter((r) => r.id !== id) })),
    [commit],
  );
  const saveDose = useCallback(
    async (dose: InsulinDose) => {
      if (!isDose(dose)) throw new Error('Check the insulin dose.');
      await commit((current) => ({ ...current, doses: upsert(current.doses, dose) }));
      success();
    },
    [commit, success],
  );
  const deleteDose = useCallback(
    (id: string) =>
      commit((current) => ({ ...current, doses: current.doses.filter((d) => d.id !== id) })),
    [commit],
  );
  const mergeEntries = useCallback(
    async (backup: Partial<Backup>) => {
      let added = 0;
      await commit((current) => {
        const mealIds = new Set(current.meals.map((m) => m.id));
        const readingKeys = new Set(current.readings.flatMap((r) => [r.id, `${r.at}|${r.mgdl}`]));
        const doseIds = new Set(current.doses.map((d) => d.id));
        // Photos never travel in a backup, so imported meals arrive without one.
        // Each accepted entry joins the set, so a file that repeats one adds it once.
        const fresh = (keys: Set<string>, ...entryKeys: string[]) => {
          if (entryKeys.some((key) => keys.has(key))) return false;
          for (const key of entryKeys) keys.add(key);
          return true;
        };
        const meals = (backup.meals ?? [])
          .filter((m) => isMeal(m) && fresh(mealIds, m.id))
          .map((m) => ({ ...m, photo: m.photo?.startsWith('sample:') ? m.photo : undefined }));
        const readings = (backup.readings ?? []).filter(
          (r) => isReading(r) && fresh(readingKeys, r.id, `${r.at}|${r.mgdl}`),
        );
        const doses = (backup.doses ?? []).filter((d) => isDose(d) && fresh(doseIds, d.id));
        added = meals.length + readings.length + doses.length;
        return {
          ...current,
          meals: [...current.meals, ...meals].sort(
            (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
          ),
          readings: newestFirst([...current.readings, ...readings]),
          doses: newestFirst([...current.doses, ...doses]),
        };
      });
      return { added };
    },
    [commit],
  );
  const removeDemo = useCallback(
    () =>
      commit((current) => ({
        ...current,
        meals: current.meals.filter((m) => !isDemoId(m.id)),
        readings: current.readings.filter((r) => !isDemoId(r.id)),
        doses: current.doses.filter((d) => !isDemoId(d.id)),
      })),
    [commit],
  );
  const eraseAll = useCallback(async () => {
    const photos = storeRef.current.meals.map((m) => m.photo);
    await commit((current) => ({ ...empty, settings: current.settings }));
    photos.forEach(removePhoto);
  }, [commit]);
  const updateSettings = useCallback(
    (settings: Settings) => commit((current) => ({ ...current, settings })),
    [commit],
  );
  const tap = useCallback(() => {
    if (storeRef.current.settings.haptics && Platform.OS !== 'web')
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, []);
  return (
    <Context.Provider
      value={{
        ...store,
        ready,
        storageError,
        draft,
        setDraft,
        saveMeal,
        deleteMeal,
        saveReading,
        deleteReading,
        saveDose,
        deleteDose,
        mergeEntries,
        removeDemo,
        eraseAll,
        updateSettings,
        toast,
        notify,
        tap,
        retry: () => {
          setReady(false);
          void load();
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing app provider');
  return value;
}
