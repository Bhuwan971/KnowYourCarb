import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  ArrowLeft,
  ChevronDown,
  Flame,
  History,
  Plus,
  Repeat2,
  Save,
  ScanLine,
  Trash2,
  TriangleAlert,
  Wand2,
  X,
  Zap,
} from 'lucide-react-native';
import {
  FoodItem,
  Meal,
  MealType,
  newMeal,
  round,
  mealSourceLabel,
  sourceLabel,
  titleFromItems,
  totalCarbs,
  tracksGlucose,
  uid,
  validateMeal,
} from '../lib/model';
import { describeImpact, lastTime, mealImpact, mealPace } from '../lib/insights';
import { formatGlucose, unitLabel } from '../lib/glucose';
import { analyzeMeal, analysisUrl, ScanInput, scanTimeoutMs } from '../lib/analysis';
import { colors as c, fonts as f, noOutline, radius, shadow } from '../lib/theme';
import { Button, Card, Chip, Choice, Field, IconButton, Type } from './ui';
import { PressableScale } from './PressableScale';
import { NumberValue } from './kit';
import { Scanner } from './Scanner';
import { FoodCard } from './meal/FoodCard';
import { MealHero } from './meal/MealHero';
import { nextQuestion, QuickCheck } from './meal/QuickCheck';
import { AddFood } from './meal/AddFood';
import { DoseCard, mealExtras } from './meal/DoseCard';
import { resolveWhen, When, whenReady, WhenPicker } from './WhenPicker';
import { useApp } from '../state/AppProvider';

const scanInput = (meal: Meal, hint?: string): ScanInput | null =>
  meal.photo && !meal.photo.startsWith('sample:')
    ? { photo: meal.photo, hint }
    : meal.prompt
      ? { text: meal.prompt, hint }
      : null;
const wantsScan = (meal: Meal, existing: boolean) =>
  !existing && !!analysisUrl && meal.source === 'manual' && !!scanInput(meal);

export function MealEditor({ initial, existing = false }: { initial: Meal; existing?: boolean }) {
  const [meal, setMeal] = useState<Meal>({
    ...initial,
    items: initial.items.map((i) => ({ ...i })),
  });
  const [scanning, setScanning] = useState(wantsScan(initial, existing));
  const [saving, setSaving] = useState(false);
  // Nothing will fill this in automatically: open the fields for typing right away.
  const typing = !existing && initial.source === 'manual' && !wantsScan(initial, existing);
  const [details, setDetails] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  // A meal typed in by hand starts on the food search, not on an empty form.
  const [adding, setAdding] = useState(typing);
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [answered, setAnswered] = useState(0);
  const [hint, setHint] = useState('');
  const [refining, setRefining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [aiFailed, setAiFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const { meals, readings, doses, settings, saveMeal, deleteMeal, setDraft, notify, tap } =
    useApp();
  const tracking = tracksGlucose(settings);
  const unit = settings.diabetes.unit;
  const [when, setWhen] = useState<When>(
    existing ? { mode: 'at', at: Date.parse(initial.createdAt) } : { mode: 'ago', minutes: 0 },
  );
  const [glucoseText, setGlucoseText] = useState('');
  const [doseText, setDoseText] = useState('');
  const insets = useSafeAreaInsets();
  const split = useWindowDimensions().width >= 900;
  const firstId = initial.items[0]?.id ?? null;
  const analyze = useCallback(
    async (input: ScanInput) => {
      if (abort.current) return;
      setScanError(null);
      setScanning(true);
      const controller = new AbortController();
      abort.current = controller;
      const timeout = setTimeout(() => controller.abort('timeout'), scanTimeoutMs);
      try {
        const result = await analyzeMeal(input, controller.signal);
        if (mounted.current && !controller.signal.aborted && abort.current === controller) {
          setMeal((m) => ({
            ...m,
            title: result.title,
            items: result.items,
            uncertainty: result.uncertainty,
            engine: result.engine,
            unmatched: result.unmatched.length ? result.unmatched : undefined,
            source: 'ai',
          }));
          setAiFailed(result.aiFailed);
          setAsked(new Set());
          setAnswered(0);
          setExpanded(null);
          setRefining(false);
          setHint('');
        }
      } catch (e) {
        if (
          mounted.current &&
          abort.current === controller &&
          controller.signal.reason !== 'cancelled'
        ) {
          // Nothing came back to review: open the fields so typing it in is one step away.
          setDetails(true);
          setExpanded((current) => current ?? firstId);
          setScanError(
            controller.signal.aborted
              ? 'That estimate took too long. Try again, or enter the nutrition yourself.'
              : e instanceof Error
                ? e.message
                : 'Couldn’t estimate this meal.',
          );
        }
      } finally {
        clearTimeout(timeout);
        if (abort.current === controller) {
          abort.current = null;
          if (mounted.current) setScanning(false);
        }
      }
    },
    [firstId],
  );
  useEffect(() => {
    mounted.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (wantsScan(initial, existing)) {
      const input = scanInput(initial)!;
      timer = setTimeout(() => void analyze(input), 0);
    }
    return () => {
      mounted.current = false;
      if (timer) clearTimeout(timer);
      abort.current?.abort('cancelled');
      abort.current = null;
    };
    // The scan starts once per opened draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing, initial.id, analyze]);
  const patch = (values: Partial<Meal>) => setMeal((m) => ({ ...m, ...values }));
  const replaceItem = (next: FoodItem) =>
    setMeal((m) => ({ ...m, items: m.items.map((item) => (item.id === next.id ? next : item)) }));
  const close = () => {
    if (saving) return;
    abort.current?.abort('cancelled');
    setDraft(null);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  // An unnamed meal is named after its foods when it is saved.
  const named = meal.title.trim() ? meal : { ...meal, title: titleFromItems(meal.items) };
  const blankStart =
    meal.items.length === 1 && !meal.items[0].name.trim() && !Number.isFinite(meal.items[0].carbs);
  const save = async () => {
    if (saving) return;
    if (!whenReady(when)) {
      setError('Check the time under “When you ate”.');
      return;
    }
    const problem = validateMeal(named);
    if (problem) {
      setError(problem);
      return;
    }
    // "Now" means the moment of saving, not the moment the photo was taken.
    const timed = { ...named, createdAt: new Date(resolveWhen(when)).toISOString() };
    const extras = tracking && !existing ? mealExtras(timed, glucoseText, doseText, unit) : {};
    if (typeof extras === 'string') {
      setError(extras);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveMeal(timed, extras);
      setDraft(null);
      notify(
        existing
          ? 'Changes saved.'
          : meal.source === 'sample'
            ? 'Sample saved. Excluded from totals.'
            : `${round(totalCarbs(meal.items))} g carbs saved${extras.dose ? ` with ${extras.dose.units} u` : ''}.`,
      );
      if (existing && router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save this meal. Please try again.');
    } finally {
      if (mounted.current) setSaving(false);
    }
  };
  const remove = async () => {
    setSaving(true);
    try {
      await deleteMeal(meal.id);
      notify('Meal removed.');
      if (router.canGoBack()) router.back();
      else router.replace('/journal');
    } catch {
      setError('Couldn’t remove this meal. Please try again.');
    } finally {
      if (mounted.current) setSaving(false);
    }
  };
  const again = () => {
    tap();
    const fresh = newMeal(meal.photo);
    setDraft({
      ...meal,
      id: fresh.id,
      createdAt: fresh.createdAt,
      mealType: fresh.mealType,
      reviewed: false,
      items: meal.items.map((item) => ({ ...item, id: uid() })),
    });
    router.push('/review');
  };
  const total = totalCarbs(meal.items);
  const problem = !existing && blankStart ? 'Add a food to see its carbs.' : validateMeal(named);
  // A typed description with a stated amount ("150 g paneer") comes back marked clear.
  const question = nextQuestion(
    meal.items,
    asked,
    (item) => meal.engine === 'local' && item.visibility === 'clear',
  );
  const described = !!meal.prompt && !(meal.photo && !meal.photo.startsWith('sample:'));
  const refineLabel =
    meal.source !== 'ai'
      ? 'Retry scan'
      : described
        ? 'Not quite right? Edit the description'
        : 'Not quite right? Rescan with a note';
  const markAsked = (key: string) => setAsked((current) => new Set(current).add(key));
  const canRescan = !!analysisUrl && meal.source !== 'sample' && !!scanInput(meal);
  const hasCarbs = Number.isFinite(total) && meal.items.length > 0;
  const previous = tracking && hasCarbs ? lastTime(meal, meals, readings, doses) : null;
  const impact = tracking && existing ? mealImpact(meal, readings, doses) : null;
  const pace = hasCarbs ? mealPace(meal) : null;
  const insight = (
    <>
      {tracking && !existing && hasCarbs && meal.source !== 'sample' && (
        <DoseCard
          meal={meal}
          glucoseText={glucoseText}
          onGlucose={setGlucoseText}
          doseText={doseText}
          onDose={setDoseText}
          when={when}
          onMealType={(mealType) => patch({ mealType })}
        />
      )}
      {impact && (impact.before || impact.after || impact.units) && (
        <Card padding={16} style={{ gap: 10 }}>
          <Type kind="eyebrow">What it did</Type>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
            {[
              {
                label: 'Before',
                value: impact.before ? formatGlucose(impact.before.mgdl, unit) : '—',
              },
              {
                label: 'About 2 h after',
                value: impact.after ? formatGlucose(impact.after.mgdl, unit) : '—',
              },
              {
                label: 'Highest in 4 h',
                value: impact.peak ? formatGlucose(impact.peak.mgdl, unit) : '—',
              },
              { label: 'Insulin', value: impact.units ? `${impact.units} u` : '—' },
            ].map((stat) => (
              <View key={stat.label} style={{ gap: 2 }}>
                <Type kind="caption">{stat.label}</Type>
                <Type style={s.stat}>{stat.value}</Type>
              </View>
            ))}
          </View>
          <Type kind="caption">
            Glucose in {unitLabel(unit)}.{' '}
            {impact.rise === null
              ? 'Log a reading before and about two hours after a meal to see its effect.'
              : ''}
          </Type>
        </Card>
      )}
      {previous && (
        <View style={s.hint}>
          <History size={17} color={c.moss} strokeWidth={2} style={{ marginTop: 2 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <Type kind="subheading">
              Last time,{' '}
              {new Date(previous.meal.createdAt).toLocaleDateString([], {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })}
            </Type>
            <Type style={s.hintBody}>
              {Math.round(previous.carbs)} g carbs: {describeImpact(previous, unit)}
            </Type>
          </View>
        </View>
      )}
      {tracking && pace && (
        <View style={s.hint}>
          {pace.kind === 'slow' ? (
            <Flame size={17} color={c.high} strokeWidth={2} style={{ marginTop: 2 }} />
          ) : (
            <Zap size={17} color={c.high} strokeWidth={2} style={{ marginTop: 2 }} />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Type kind="subheading">{pace.title}</Type>
            <Type style={s.hintBody}>{pace.body}</Type>
          </View>
        </View>
      )}
    </>
  );
  const results = (
    <View style={{ gap: 14 }}>
      {!scanning && !existing && !!meal.unmatched?.length && (
        <View style={s.missed} accessibilityRole="alert">
          <TriangleAlert size={18} color={c.butterInk} strokeWidth={2.2} />
          <View style={{ flex: 1, gap: 3 }}>
            <Type style={s.missedTitle}>
              Not counted: {meal.unmatched.map((phrase) => `“${phrase}”`).join(', ')}
            </Type>
            <Type style={s.missedBody}>
              Carbsy didn’t recognise {meal.unmatched.length === 1 ? 'this' : 'these'}, so the total
              leaves {meal.unmatched.length === 1 ? 'it' : 'them'} out. Add{' '}
              {meal.unmatched.length === 1 ? 'it' : 'them'} below if{' '}
              {meal.unmatched.length === 1 ? 'it has' : 'they have'} carbs.
            </Type>
          </View>
        </View>
      )}
      {!scanning && aiFailed && (
        <Type kind="small">
          The AI estimate wasn’t available, so these foods were matched by name to USDA records
          instead. Check the amounts.
        </Type>
      )}
      {!scanning && (meal.source === 'ai' || meal.source === 'sample' || existing) && (
        <QuickCheck
          question={question}
          answered={answered}
          onAnswer={(next, key) => {
            tap();
            replaceItem(next);
            markAsked(key);
            setAnswered((n) => n + 1);
          }}
          onSkip={markAsked}
        />
      )}
      <View style={s.sectionRow}>
        <Type kind="heading">
          {adding && blankStart
            ? 'What did you have?'
            : `${meal.items.length} ${meal.items.length === 1 ? 'food' : 'foods'}`}
        </Type>
        {named.title ? (
          <Type kind="caption" numberOfLines={1} style={{ flexShrink: 1 }}>
            {named.title}
          </Type>
        ) : null}
      </View>
      {(adding && blankStart ? [] : meal.items).map((item, index) => (
        <View key={item.id}>
          <FoodCard
            item={item}
            index={index}
            expanded={expanded === item.id}
            onToggle={() => setExpanded(expanded === item.id ? null : item.id)}
            onChange={replaceItem}
            onRemove={() => {
              tap();
              patch({ items: meal.items.filter((i) => i.id !== item.id) });
            }}
            tap={tap}
          />
        </View>
      ))}
      {adding ? (
        <AddFood
          meals={meals}
          onClose={() => {
            setAdding(false);
            // Closing the search on an empty meal leaves the blank row open for typing.
            if (blankStart) setExpanded(meal.items[0].id);
          }}
          onAdd={(item, expand) => {
            tap();
            setMeal((m) => ({
              ...m,
              // Replace the blank starter row instead of stacking another empty one.
              items: [...m.items.filter((i) => i.name.trim() || Number.isFinite(i.carbs)), item],
            }));
            setExpanded(expand ? item.id : null);
            setAdding(false);
          }}
        />
      ) : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add another food"
          onPress={() => {
            tap();
            setAdding(true);
          }}
          style={s.add}
          hoverStyle={{ backgroundColor: c.sageDeep }}
        >
          <View style={s.addIcon}>
            <Plus size={16} color={c.white} strokeWidth={2.6} />
          </View>
          <View style={{ flex: 1 }}>
            <Type style={{ fontFamily: f.bold, fontSize: 14, color: c.pine }}>Add a food</Type>
          </View>
        </PressableScale>
      )}
      {canRescan &&
        (refining ? (
          <Card padding={16} style={{ gap: 10 }}>
            <Type kind="label">
              {described ? 'What did you have?' : 'Tell Carbsy what it missed'}
            </Type>
            <TextInput
              accessibilityLabel={described ? 'Meal description' : 'Note for the rescan'}
              placeholder={
                described
                  ? 'e.g. 2 slices of toast with butter and a banana'
                  : 'e.g. brown rice, about half eaten, diet soda'
              }
              placeholderTextColor={c.faint}
              value={hint}
              onChangeText={setHint}
              maxLength={described ? 600 : 300}
              style={s.refineInput}
              multiline
            />
            <Type kind="caption">
              {described
                ? 'Amounts help: “1 cup”, “2 slices”, “150 g”. This replaces the foods above.'
                : 'Rescanning replaces the foods above.'}
            </Type>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                label={described ? 'Work it out again' : 'Rescan with note'}
                icon={described ? Wand2 : ScanLine}
                disabled={described && !hint.trim()}
                onPress={() => {
                  tap();
                  if (described) {
                    const text = hint.trim();
                    setMeal((m) => ({ ...m, prompt: text }));
                    void analyze({ text });
                  } else void analyze(scanInput(meal, hint.trim() || undefined)!);
                }}
                style={{ flex: 1 }}
              />
              <Button label="Cancel" variant="ghost" onPress={() => setRefining(false)} />
            </View>
          </Card>
        ) : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={refineLabel}
            onPress={() => {
              if (meal.source === 'ai') {
                if (described) setHint(meal.prompt ?? '');
                setRefining(true);
              } else {
                tap();
                void analyze(scanInput(meal)!);
              }
            }}
            style={s.refineLink}
          >
            <Wand2 size={15} color={c.moss} strokeWidth={2.2} />
            <Type style={{ fontSize: 13, color: c.moss, fontFamily: f.bold }}>{refineLabel}</Type>
          </PressableScale>
        ))}
      {!analysisUrl && meal.photo && meal.source !== 'sample' && meal.source !== 'ai' && (
        <Type kind="small">Add nutrition from a label.</Type>
      )}
      {scanError && (
        <Type accessibilityRole="alert" style={{ color: c.error, fontSize: 13 }}>
          {scanError}
        </Type>
      )}
      {!split && !scanning && insight}
      <Card padding={16}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={details ? 'Hide meal details' : 'Edit meal details'}
          aria-expanded={details}
          accessibilityState={{ expanded: details }}
          onPress={() => setDetails(!details)}
          style={s.detailsHead}
        >
          <Type style={{ fontFamily: f.bold, fontSize: 15 }}>Name, time & note</Type>
          <View style={[s.chevron, details && { backgroundColor: c.ink }]}>
            <ChevronDown
              size={15}
              color={details ? c.white : c.muted}
              strokeWidth={2.4}
              style={{ transform: [{ rotate: details ? '180deg' : '0deg' }] }}
            />
          </View>
        </PressableScale>
        {details && (
          <View style={{ gap: 16, marginTop: 14 }}>
            <Field
              label="Meal name"
              value={meal.title}
              onChangeText={(title) => patch({ title })}
              placeholder={titleFromItems(meal.items) || 'Tuesday tacos'}
              maxLength={100}
            />
            <View style={{ gap: 9 }}>
              <Type kind="label">Meal</Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(['Breakfast', 'Lunch', 'Dinner', 'Snack'] as MealType[]).map((type) => (
                  <Choice
                    key={type}
                    label={type}
                    selected={meal.mealType === type}
                    onPress={() => patch({ mealType: type })}
                  />
                ))}
              </View>
            </View>
            <WhenPicker value={when} onChange={setWhen} label="When you ate" />
            {meal.source !== 'sample' && meal.source !== 'ai' && (
              <View style={{ gap: 9 }}>
                <Type kind="label">Source</Type>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['manual', 'label'] as const).map((source) => (
                    <Choice
                      key={source}
                      label={sourceLabel[source]}
                      selected={meal.source === source}
                      onPress={() => patch({ source })}
                    />
                  ))}
                </View>
              </View>
            )}
            <Field
              label="Note (optional)"
              value={meal.note}
              onChangeText={(note) => patch({ note })}
              placeholder="Ate half, long walk after, restaurant portion…"
              multiline
              maxLength={1000}
              style={{ minHeight: 84, textAlignVertical: 'top' }}
            />
          </View>
        )}
      </Card>
      {existing && (
        <View style={{ gap: 10 }}>
          <Button label="Had this again" icon={Repeat2} variant="secondary" onPress={again} />
          {confirmDelete ? (
            <View style={s.confirm}>
              <Type style={{ fontSize: 14, fontFamily: f.medium, color: c.low }}>
                Remove this meal and its photo from your journal? Linked readings and doses stay.
              </Type>
              <Button
                label="Yes, remove this meal"
                icon={Trash2}
                variant="danger"
                busy={saving}
                onPress={() => void remove()}
              />
              <Button
                label="Keep it"
                variant="ghost"
                onPress={() => setConfirmDelete(false)}
                disabled={saving}
              />
            </View>
          ) : (
            <Button
              label="Remove meal"
              icon={Trash2}
              variant="danger"
              onPress={() => setConfirmDelete(true)}
            />
          )}
        </View>
      )}
    </View>
  );
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={s.top}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
            <IconButton
              label={existing ? 'Back' : 'Discard this meal'}
              icon={existing ? ArrowLeft : X}
              onPress={close}
              disabled={saving}
            />
            <Type kind="heading">
              {scanning
                ? 'Working it out'
                : existing
                  ? 'Meal'
                  : meal.source === 'manual'
                    ? 'Add a meal'
                    : 'Review your meal'}
            </Type>
          </View>
          <Chip color={scanning ? c.limeSoft : c.sage} textColor={scanning ? c.limeInk : c.pine}>
            {scanning ? 'SCANNING' : mealSourceLabel(meal).toUpperCase()}
          </Chip>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.content}
          showsVerticalScrollIndicator={false}
        >
          {scanning ? (
            <>
              <Scanner photo={meal.photo} prompt={meal.photo ? undefined : meal.prompt} />
              <Button
                label="Cancel and review manually"
                variant="ghost"
                onPress={() => {
                  abort.current?.abort('cancelled');
                  abort.current = null;
                  setScanning(false);
                  setDetails(true);
                  setExpanded(meal.items[0]?.id ?? null);
                }}
                style={{ alignSelf: 'center', marginTop: 12 }}
              />
            </>
          ) : (
            <View style={{ flexDirection: split ? 'row' : 'column', gap: 22 }}>
              <View style={{ flex: split ? 1 : undefined, gap: 14 }}>
                <MealHero meal={meal} />
                {split && insight}
              </View>
              <View style={{ flex: split ? 1 : undefined }}>{results}</View>
            </View>
          )}
        </ScrollView>
        {!scanning && (
          <View style={[s.saveBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
            <View style={{ flex: 1 }}>
              {error ? (
                <Type
                  accessibilityRole="alert"
                  style={{ color: c.error, fontSize: 12, lineHeight: 17 }}
                >
                  {error}
                </Type>
              ) : problem ? (
                <Type kind="caption" style={{ lineHeight: 17 }}>
                  {problem}
                </Type>
              ) : (
                <View>
                  <Type kind="caption">Total carbs</Type>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                    <NumberValue
                      value={Number.isFinite(total) ? total : null}
                      decimals={1}
                      style={s.barTotal}
                    />
                    <Type style={{ fontFamily: f.display, color: c.muted, fontSize: 18 }}> g</Type>
                  </View>
                </View>
              )}
            </View>
            <Button
              label={existing ? 'Save changes' : 'Save meal'}
              icon={Save}
              busy={saving}
              disabled={!!problem}
              onPress={() => void save()}
            />
          </View>
        )}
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
    gap: 10,
  },
  content: {
    padding: 20,
    paddingTop: 8,
    paddingBottom: 40,
    maxWidth: 1100,
    width: '100%',
    alignSelf: 'center',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 4,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    minHeight: 60,
    borderRadius: radius.lg,
    backgroundColor: c.sage,
  },
  addIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: c.pine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refineInput: {
    minHeight: 68,
    borderRadius: radius.md,
    backgroundColor: c.surfaceAlt,
    padding: 13,
    fontFamily: f.medium,
    fontSize: 14,
    color: c.ink,
    textAlignVertical: 'top',
    ...noOutline,
  },
  refineLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 40,
    alignSelf: 'flex-start',
  },
  detailsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 30,
  },
  chevron: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: c.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirm: { gap: 9, padding: 16, borderRadius: radius.lg, backgroundColor: c.lowTint },
  hint: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
  },
  hintBody: { fontSize: 14, lineHeight: 20, color: c.inkSoft },
  missed: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: c.butter,
  },
  missedTitle: { fontSize: 14, lineHeight: 20, fontFamily: f.bold, color: c.butterInk },
  missedBody: { fontSize: 13, lineHeight: 19, color: c.butterInk },
  stat: { fontFamily: f.display, fontSize: 26, lineHeight: 30 },
  saveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 14,
    backgroundColor: c.surface,
    ...shadow.rise,
  },
  barTotal: { fontFamily: f.display, fontSize: 34, lineHeight: 36, letterSpacing: -0.6 },
});
