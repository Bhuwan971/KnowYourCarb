import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Minus, Plus, Trash2 } from 'lucide-react-native';
import { useApp } from '../state/AppProvider';
import { uid } from '../lib/model';
import { formatGlucose, timeAgo, unitLabel } from '../lib/glucose';
import { isDemoId } from '../lib/demo';
import {
  DOSE_MAX,
  formatUnits,
  FRESH_READING_MIN,
  InsulinDose,
  InsulinKind,
  doseContext,
  roundDose,
  suggestDose,
} from '../lib/insulin';
import { colors as c, fonts as f, radius, noOutline } from '../lib/theme';
import { Button, Card, Choice, Field, IconButton, Segmented, Type } from '../components/ui';
import { closeScreen, Frame } from '../components/Frame';
import { resolveWhen, When, whenReady, WhenPicker } from '../components/WhenPicker';
import { useNow } from '../hooks/useNow';

type Reason = NonNullable<InsulinDose['reason']>;
const reasons: { key: Reason; label: string }[] = [
  { key: 'meal', label: 'For a meal' },
  { key: 'correction', label: 'Correction' },
  { key: 'both', label: 'Meal + correction' },
];

export default function InsulinScreen() {
  const params = useLocalSearchParams<{ id?: string; kind?: string }>();
  const { doses, readings, settings, saveDose, deleteDose, notify, tap } = useApp();
  const now = useNow();
  const existing = useMemo(() => doses.find((dose) => dose.id === params.id), [doses, params.id]);
  const d = settings.diabetes;
  const step = d.dose.increment;
  const [kind, setKind] = useState<InsulinKind>(
    existing?.kind ?? (params.kind === 'basal' ? 'basal' : 'bolus'),
  );
  const [text, setText] = useState(existing ? formatUnits(existing.units) : '');
  const [reason, setReason] = useState<Reason | undefined>(existing?.reason);
  const [when, setWhen] = useState<When>(
    existing ? { mode: 'at', at: Date.parse(existing.at) } : { mode: 'ago', minutes: 0 },
  );
  const [note, setNote] = useState(existing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const value = Number(text.trim().replace(',', '.'));
  const units =
    text.trim() && Number.isFinite(value) && value > 0 && value <= DOSE_MAX ? value : null;
  const invalid = text.trim() !== '' && units === null;
  // Everything already working, leaving out the dose being edited.
  const others = useMemo(() => doses.filter((dose) => dose.id !== existing?.id), [doses, existing]);
  // Only the person's own entries feed the arithmetic: sample data never does.
  const { fresh, unresolvedLow, iob } = doseContext(readings, others, d.dose.diaHours, now);
  const lastBolus = others.find(
    (dose) =>
      dose.kind === 'bolus' && !isDemoId(dose.id) && now - Date.parse(dose.at) < 2 * 3_600_000,
  );
  const correction =
    kind === 'bolus' && !existing && d.dose.enabled && d.dose.isf
      ? suggestDose({
          carbs: 0,
          glucose: fresh?.mgdl ?? unresolvedLow?.mgdl ?? null,
          iob,
          settings: d.dose,
        })
      : null;
  const big = units !== null && kind === 'bolus' && units > d.dose.maxBolus;

  const bump = (direction: 1 | -1) => {
    tap();
    const next = roundDose(Math.max(0, (units ?? 0) + direction * step), step);
    setText(next > 0 ? formatUnits(Math.min(next, DOSE_MAX)) : '');
  };
  const busy = useRef(false);
  const save = async () => {
    if (units === null || !whenReady(when) || busy.current) return;
    busy.current = true;
    setSaving(true);
    const dose: InsulinDose = {
      id: existing?.id ?? uid(),
      at: new Date(resolveWhen(when)).toISOString(),
      units,
      kind,
      reason: kind === 'bolus' ? reason : undefined,
      mealId: existing?.mealId,
      note: note.trim() || undefined,
    };
    try {
      await saveDose(dose);
      notify(existing ? 'Dose updated.' : `${formatUnits(units)} u logged.`);
      closeScreen();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Couldn’t save this dose.');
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
      await deleteDose(existing.id);
      notify('Dose deleted.');
      closeScreen();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Couldn’t delete this dose.');
    }
  };

  return (
    <Frame
      title={existing ? 'Edit dose' : 'Log insulin'}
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
            label={existing ? 'Save changes' : 'Save dose'}
            icon={Check}
            size="lg"
            busy={saving}
            disabled={units === null || !whenReady(when)}
            onPress={() => void save()}
            style={{ flex: 1 }}
          />
        </>
      }
    >
      <Segmented
        label="Kind of insulin"
        stretch
        value={kind}
        onChange={(next) => {
          tap();
          setKind(next);
        }}
        options={[
          { key: 'bolus', label: 'Mealtime / correction' },
          { key: 'basal', label: 'Long-acting' },
        ]}
      />

      <View style={s.panel}>
        <Type kind="eyebrow" style={{ color: c.insulin }}>
          {kind === 'basal' ? 'Basal dose' : 'Bolus dose'}
        </Type>
        <View style={s.stepper}>
          <IconButton
            label={`Decrease by ${formatUnits(step)} units`}
            icon={Minus}
            onPress={() => bump(-1)}
            size={48}
          />
          <TextInput
            accessibilityLabel="Insulin units"
            value={text}
            onChangeText={(next) => setText(next.replace(/[^0-9.,]/g, '').slice(0, 5))}
            placeholder="0"
            placeholderTextColor={c.faint}
            keyboardType="decimal-pad"
            inputMode="decimal"
            autoFocus={!existing}
            selectTextOnFocus
            style={s.number}
          />
          <IconButton
            label={`Increase by ${formatUnits(step)} units`}
            icon={Plus}
            onPress={() => bump(1)}
            size={48}
          />
        </View>
        <Type style={s.unit}>UNITS</Type>
        {invalid && (
          <Type accessibilityRole="alert" kind="caption" style={{ color: c.low, marginTop: 8 }}>
            Enter a dose between 0 and {DOSE_MAX} units.
          </Type>
        )}
        {big && (
          <Type accessibilityRole="alert" kind="caption" style={{ color: c.high, marginTop: 8 }}>
            That’s above the largest single dose in your settings ({formatUnits(d.dose.maxBolus)}{' '}
            u). Check the number before saving.
          </Type>
        )}
      </View>

      {kind === 'bolus' && (iob > 0 || lastBolus) && !existing && (
        <Card tone="flat" padding={16} style={{ gap: 4 }}>
          <Type kind="eyebrow">Still active</Type>
          <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
            About <Type style={s.strong}>{formatUnits(Math.round(iob * 10) / 10)} u</Type> from
            earlier doses is still working
            {lastBolus
              ? ` (you took ${formatUnits(lastBolus.units)} u ${timeAgo(lastBolus.at, now)})`
              : ''}
            . Stacking corrections on active insulin is a common cause of lows.
          </Type>
        </Card>
      )}

      {correction && correction.status === 'ok' && fresh && (
        <Card padding={16} style={{ gap: 10 }}>
          <Type kind="eyebrow">Correction from your settings</Type>
          <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
            {formatGlucose(fresh.mgdl, d.unit)} {unitLabel(d.unit)} {timeAgo(fresh.at, now)}, target{' '}
            {formatGlucose(d.dose.target, d.unit)}, less {formatUnits(correction.iobUsed)} u still
            active:
          </Type>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Type style={s.suggested}>{formatUnits(correction.suggested)} u</Type>
            {correction.suggested > 0 && (
              <Button
                label="Use this"
                size="sm"
                variant="secondary"
                onPress={() => {
                  tap();
                  setText(formatUnits(correction.suggested));
                  setReason('correction');
                }}
              />
            )}
          </View>
          <Type kind="caption">
            Arithmetic on the ratios you entered, not medical advice. You decide the dose.
          </Type>
        </Card>
      )}
      {correction && correction.status === 'low' && (
        <Card tone="flat" padding={16} style={{ gap: 4, backgroundColor: c.lowTint }}>
          <Type kind="subheading" style={{ color: c.low }}>
            Your last reading was low
          </Type>
          <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
            Treat the low and recheck before taking a correction.
          </Type>
        </Card>
      )}
      {correction && !fresh && (
        <Card tone="flat" padding={16} style={{ gap: 8 }}>
          <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
            Log a reading from the last {FRESH_READING_MIN} minutes to see a correction worked out
            from your settings.
          </Type>
          <Button
            label="Log glucose"
            size="sm"
            variant="outline"
            onPress={() => router.navigate('/glucose')}
            style={{ alignSelf: 'flex-start' }}
          />
        </Card>
      )}

      {kind === 'bolus' && (
        <View style={{ gap: 10 }}>
          <Type kind="eyebrow">What it’s for (optional)</Type>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {reasons.map((option) => (
              <Choice
                key={option.key}
                label={option.label}
                selected={reason === option.key}
                onPress={() => {
                  tap();
                  setReason(reason === option.key ? undefined : option.key);
                }}
              />
            ))}
          </View>
        </View>
      )}

      <WhenPicker value={when} onChange={setWhen} />

      <Field
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="Pre-bolused 15 min, new site, pen changed…"
        maxLength={140}
      />
    </Frame>
  );
}

const s = StyleSheet.create({
  panel: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderRadius: radius.xl,
    backgroundColor: c.insulinTint,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: 8 },
  number: {
    flex: 1,
    minWidth: 0,
    fontFamily: f.display,
    fontSize: 96,
    lineHeight: 104,
    height: 112,
    textAlign: 'center',
    letterSpacing: -2,
    color: c.insulin,
    ...noOutline,
    padding: 0,
  },
  unit: { fontFamily: f.mono, fontSize: 12, letterSpacing: 1.4, color: c.insulin },
  strong: { fontFamily: f.bold, fontSize: 14, color: c.ink },
  suggested: { fontFamily: f.display, fontSize: 40, lineHeight: 44, color: c.ink },
});
