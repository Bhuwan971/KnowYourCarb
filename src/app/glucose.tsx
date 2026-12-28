import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Check, Trash2, TriangleAlert } from 'lucide-react-native';
import { useApp } from '../state/AppProvider';
import { uid } from '../lib/model';
import {
  contextLabels,
  formatGlucose,
  GLUCOSE_MAX,
  GLUCOSE_MIN,
  GlucoseReading,
  parseGlucose,
  ReadingContext,
  toUnit,
  unitLabel,
  zoneLabels,
  zoneOf,
} from '../lib/glucose';
import type { Targets } from '../lib/glucose';
import { colors as c, fonts as f, radius, zoneColors, noOutline } from '../lib/theme';
import { Button, Choice, Field, Type } from '../components/ui';
import { closeScreen, Frame } from '../components/Frame';
import { resolveWhen, When, whenReady, WhenPicker } from '../components/WhenPicker';

const contexts = Object.keys(contextLabels) as ReadingContext[];

// What to do about a reading that needs action now. Standard first-aid guidance, nothing personal.
function guidance(mgdl: number, targets: Targets, show: (mgdl: number) => string) {
  // Zones, not raw comparisons, so a value typed in mmol/L lands where every other screen puts it.
  const zone = zoneOf(mgdl, targets);
  if (zone === 'veryLow')
    return {
      tone: 'veryLow' as const,
      title: 'Treat this low now',
      body: 'Take 15–20 g of fast-acting carbs (glucose tablets, juice, regular soda) and recheck in 15 minutes. If you feel confused or can’t swallow safely, get help from someone nearby: this is what glucagon and emergency services are for.',
    };
  if (zone === 'low' && zoneOf(mgdl) === 'low')
    return {
      tone: 'low' as const,
      title: 'Treat the low first',
      body: 'Take about 15 g of fast-acting carbs, wait 15 minutes, then recheck. Repeat if you are still low.',
    };
  if (zone === 'low')
    return {
      tone: 'low' as const,
      title: 'Under your range',
      body: `Not a low yet, but below the ${show(targets.targetLow)} you set. Recheck soon, sooner if you have insulin active or feel it dropping.`,
    };
  if (zone === 'veryHigh')
    return {
      tone: 'veryHigh' as const,
      title: `Above ${show(250)}`,
      body: 'If this lasts a few hours or you feel unwell, check for ketones and follow your sick-day plan. Moderate or high ketones, vomiting or trouble breathing need your care team or emergency care.',
    };
  return null;
}

export default function GlucoseScreen() {
  const { id, context: presetContext } = useLocalSearchParams<{ id?: string; context?: string }>();
  const { readings, settings, saveReading, deleteReading, notify, tap } = useApp();
  const existing = useMemo(() => readings.find((r) => r.id === id), [readings, id]);
  const d = settings.diabetes;
  const unit = d.unit;
  const [text, setText] = useState(existing ? formatGlucose(existing.mgdl, unit) : '');
  const [when, setWhen] = useState<When>(
    existing ? { mode: 'at', at: Date.parse(existing.at) } : { mode: 'ago', minutes: 0 },
  );
  const [context, setContext] = useState<ReadingContext | undefined>(
    existing?.context ??
      (contexts.includes(presetContext as ReadingContext)
        ? (presetContext as ReadingContext)
        : undefined),
  );
  const [note, setNote] = useState(existing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // An untouched number keeps its stored value: 181 mg/dL shows as 10.0 mmol/L, and reading
  // that back would save 180 and move it into range.
  const mgdl =
    existing && text === formatGlucose(existing.mgdl, unit)
      ? existing.mgdl
      : parseGlucose(text, unit);
  const zone = mgdl === null ? null : zoneOf(mgdl, d);
  const tone = zone ? zoneColors[zone] : null;
  const show = (value: number) => `${formatGlucose(value, unit)} ${unitLabel(unit)}`;
  const help = mgdl === null ? null : guidance(mgdl, d, show);
  const outOfRange = text.trim() !== '' && mgdl === null;

  const busy = useRef(false);
  const save = async () => {
    if (mgdl === null || !whenReady(when) || busy.current) return;
    busy.current = true;
    setSaving(true);
    const reading: GlucoseReading = {
      id: existing?.id ?? uid(),
      at: new Date(resolveWhen(when)).toISOString(),
      mgdl,
      context,
      note: note.trim() || undefined,
      source: existing?.source ?? 'manual',
      mealId: existing?.mealId,
    };
    try {
      await saveReading(reading);
      notify(
        mgdl < d.targetLow
          ? 'Saved. Recheck in 15 minutes.'
          : existing
            ? 'Reading updated.'
            : 'Reading saved.',
      );
      closeScreen();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Couldn’t save this reading.');
      setSaving(false);
      busy.current = false;
    }
  };
  const remove = async () => {
    if (!existing) return;
    if (!confirming) {
      setConfirming(true);
      setTimeout(() => setConfirming(false), 4000);
      return;
    }
    try {
      await deleteReading(existing.id);
      notify('Reading deleted.');
      closeScreen();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Couldn’t delete this reading.');
    }
  };

  return (
    <Frame
      title={existing ? 'Edit reading' : 'Log glucose'}
      footer={
        <>
          {existing && (
            <Button
              label={confirming ? 'Tap again to delete' : 'Delete'}
              icon={Trash2}
              variant="danger"
              onPress={() => void remove()}
            />
          )}
          <Button
            label={existing ? 'Save changes' : 'Save reading'}
            icon={Check}
            size="lg"
            busy={saving}
            disabled={mgdl === null || !whenReady(when)}
            onPress={() => void save()}
            style={{ flex: 1 }}
          />
        </>
      }
    >
      <View style={[s.panel, tone ? { backgroundColor: tone.tint } : null]}>
        <Type kind="eyebrow" style={{ color: tone ? tone.ink : c.muted }}>
          {zone ? zoneLabels[zone] : 'Your reading'}
        </Type>
        <TextInput
          accessibilityLabel={`Glucose in ${unitLabel(unit)}`}
          value={text}
          onChangeText={(value) => setText(value.replace(/[^0-9.,]/g, '').slice(0, 5))}
          placeholder={unit === 'mmol' ? '5.6' : '100'}
          placeholderTextColor={c.faint}
          keyboardType="decimal-pad"
          inputMode="decimal"
          autoFocus={!existing}
          selectTextOnFocus
          style={[s.number, { color: tone ? tone.ink : c.ink }]}
        />
        <Type style={[s.unit, tone ? { color: tone.ink } : null]}>{unitLabel(unit)}</Type>
        {outOfRange && (
          <Type accessibilityRole="alert" kind="caption" style={{ color: c.low, marginTop: 8 }}>
            Enter a value between {toUnit(GLUCOSE_MIN, unit)} and {toUnit(GLUCOSE_MAX, unit)}{' '}
            {unitLabel(unit)}. Meters show LO or HI outside that.
          </Type>
        )}
      </View>

      {help && (
        <View
          accessibilityRole="alert"
          style={[s.help, { backgroundColor: zoneColors[help.tone].tint }]}
        >
          <TriangleAlert size={20} color={zoneColors[help.tone].ink} strokeWidth={2} />
          <View style={{ flex: 1, gap: 4 }}>
            <Type kind="subheading" style={{ color: zoneColors[help.tone].ink }}>
              {help.title}
            </Type>
            <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>{help.body}</Type>
          </View>
        </View>
      )}

      <WhenPicker value={when} onChange={setWhen} />

      <View style={{ gap: 10 }}>
        <Type kind="eyebrow">What’s going on (optional)</Type>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {contexts.map((key) => (
            <Choice
              key={key}
              label={contextLabels[key]}
              selected={context === key}
              onPress={() => {
                tap();
                setContext(context === key ? undefined : key);
              }}
            />
          ))}
        </View>
      </View>

      <Field
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="After a run, new sensor, feeling shaky…"
        maxLength={140}
      />
    </Frame>
  );
}

const s = StyleSheet.create({
  panel: {
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 20,
    borderRadius: radius.xl,
    backgroundColor: c.surface,
  },
  number: {
    fontFamily: f.display,
    fontSize: 108,
    lineHeight: 116,
    height: 124,
    width: '100%',
    textAlign: 'center',
    letterSpacing: -3,
    ...noOutline,
    padding: 0,
  },
  unit: { fontFamily: f.mono, fontSize: 12, letterSpacing: 1, color: c.muted },
  help: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: radius.lg },
});
