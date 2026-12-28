import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Info, TriangleAlert } from 'lucide-react-native';
import { useApp } from '../../state/AppProvider';
import { doseCarbs, Meal, MealType, totalCarbs, totalCarbsRange, uid } from '../../lib/model';
import { formatGlucose, GlucoseReading, parseGlucose, timeAgo, unitLabel } from '../../lib/glucose';
import {
  DOSE_MAX,
  doseContext,
  DoseNote,
  formatUnits,
  InsulinDose,
  suggestDose,
} from '../../lib/insulin';
import { colors as c, fonts as f, radius } from '../../lib/theme';
import { Button, Card, Chip, Choice, Divider, Field, Type } from '../ui';
import { TextLink } from '../Shell';
import { useNow } from '../../hooks/useNow';
import { resolveWhen, When } from '../WhenPicker';

const slots: MealType[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
// A meal logged this far back is a record of what happened, not a dose to work out now.
const PAST_MEAL_MIN = 10;

const parseUnits = (text: string) => {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(value) && value > 0 && value <= DOSE_MAX ? value : null;
};

// The reading and dose typed beside a meal, ready to save with it. A string is what's wrong.
// Both carry the meal's own time: for a meal logged now that is now, and for a meal logged
// afterwards the card asks for what happened then (and works out no dose).
export function mealExtras(
  meal: Meal,
  glucoseText: string,
  doseText: string,
  unit: 'mgdl' | 'mmol',
): { reading?: GlucoseReading; dose?: InsulinDose } | string {
  const extras: { reading?: GlucoseReading; dose?: InsulinDose } = {};
  if (glucoseText.trim()) {
    const mgdl = parseGlucose(glucoseText, unit);
    if (mgdl === null) return 'Check the glucose value beside this meal.';
    extras.reading = {
      id: uid(),
      at: meal.createdAt,
      mgdl,
      context: 'before-meal',
      source: 'manual',
      mealId: meal.id,
    };
  }
  if (doseText.trim()) {
    const units = parseUnits(doseText);
    if (units === null) return `Enter an insulin dose between 0 and ${DOSE_MAX} units.`;
    extras.dose = {
      id: uid(),
      at: meal.createdAt,
      units,
      kind: 'bolus',
      reason: 'meal',
      mealId: meal.id,
    };
  }
  return extras;
}

function Line({ label, detail, value }: { label: string; detail?: string; value: string }) {
  return (
    <View style={s.line}>
      <View style={{ flex: 1 }}>
        <Type style={{ fontSize: 14, lineHeight: 19, fontFamily: f.medium }}>{label}</Type>
        {detail ? <Type kind="caption">{detail}</Type> : null}
      </View>
      <Type style={s.lineValue}>{value}</Type>
    </View>
  );
}

function Notes({ notes }: { notes: DoseNote[] }) {
  return (
    <>
      {notes.map((note) => {
        const warn = note.tone !== 'info';
        const Icon = warn ? TriangleAlert : Info;
        const ink = note.tone === 'danger' ? c.low : warn ? c.high : c.muted;
        return (
          <View
            key={note.text}
            accessibilityRole={warn ? 'alert' : undefined}
            style={[
              s.note,
              warn && {
                backgroundColor: note.tone === 'danger' ? c.lowTint : c.highTint,
                padding: 12,
              },
            ]}
          >
            <Icon size={15} color={ink} strokeWidth={2} style={{ marginTop: 2 }} />
            <Type style={{ flex: 1, fontSize: 13, lineHeight: 19, color: warn ? c.ink : c.muted }}>
              {note.text}
            </Type>
          </View>
        );
      })}
    </>
  );
}

// Glucose and insulin beside a meal. With the dose helper on it shows the arithmetic from the
// person's own ratios; either way nothing is logged unless they type or tap it in.
export function DoseCard({
  meal,
  glucoseText,
  onGlucose,
  doseText,
  onDose,
  when,
  onMealType,
}: {
  meal: Meal;
  glucoseText: string;
  onGlucose: (text: string) => void;
  doseText: string;
  onDose: (text: string) => void;
  when: When;
  onMealType: (type: MealType) => void;
}) {
  const { settings, readings, doses, tap } = useApp();
  const now = useNow();
  // The suggestion the person tapped in, so a later change to the meal can be called out.
  const [picked, setPicked] = useState<number | null>(null);
  const past = now - resolveWhen(when, now) > PAST_MEAL_MIN * 60_000;
  const d = settings.diabetes;
  const unit = d.unit;
  const total = totalCarbs(meal.items);
  const carbs = doseCarbs(meal.items, d.carbBasis);
  // Only the person's own entries count here: sample readings and doses never feed a dose.
  const context = doseContext(readings, doses, d.dose.diaHours, now);
  const fresh = past ? null : context.fresh;
  const iob = context.iob;
  const typed = glucoseText.trim() ? parseGlucose(glucoseText, unit) : null;
  const glucose = glucoseText.trim() ? typed : (fresh?.mgdl ?? null);
  // A low that was never rechecked still stands until a newer number says otherwise.
  const standingLow = !past && !glucoseText.trim() ? context.unresolvedLow : null;
  const bySlot = slots.some((slot) => d.dose.icrByMeal[slot]);
  const range = totalCarbsRange(meal.items);
  // The helper counts net carbs when asked to, so the likely range moves down with it.
  const shift = Number.isFinite(total) && Number.isFinite(carbs) ? total - carbs : 0;
  const result =
    d.dose.enabled && Number.isFinite(carbs) && !past && !standingLow
      ? suggestDose({
          carbs,
          carbsRange: range
            ? { min: Math.max(0, range.min - shift), max: Math.max(0, range.max - shift) }
            : null,
          glucose,
          iob,
          settings: d.dose,
          mealType: meal.mealType,
        })
      : null;
  const show = (mgdl: number) => formatGlucose(mgdl, unit);
  const stale =
    picked !== null &&
    result?.status === 'ok' &&
    parseUnits(doseText) === picked &&
    result.suggested !== picked;
  const signed = (units: number) =>
    `${units < 0 ? '−' : '+'}${formatUnits(Math.abs(Math.round(units * 100) / 100))} u`;

  return (
    <Card padding={18} style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Type kind="heading" style={{ flex: 1 }}>
          Glucose & insulin
        </Type>
        {iob > 0.05 && (
          <Chip color={c.insulinTint} textColor={c.insulin}>
            {formatUnits(Math.round(iob * 10) / 10)} U ACTIVE
          </Chip>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Field
          inline
          label={past ? 'Glucose before eating' : 'Glucose now'}
          value={glucoseText}
          onChangeText={(text) => onGlucose(text.replace(/[^0-9.,]/g, '').slice(0, 5))}
          placeholder={fresh ? show(fresh.mgdl) : unit === 'mmol' ? '5.6' : '100'}
          keyboardType="decimal-pad"
          inputMode="decimal"
          suffix={unitLabel(unit)}
          hint={
            glucoseText.trim()
              ? typed === null
                ? 'That doesn’t look like a meter reading.'
                : past
                  ? 'Saved at the meal’s time as a before-meal reading.'
                  : 'Saved with the meal as a before-meal reading.'
              : fresh
                ? `Using your reading from ${timeAgo(fresh.at, now)}.`
                : past
                  ? 'Optional. What it was back then.'
                  : 'Optional. Adds a before-meal reading.'
          }
        />
        <Field
          inline
          label={past ? 'Insulin taken then' : 'Insulin taken'}
          value={doseText}
          onChangeText={(text) => {
            setPicked(null);
            onDose(text.replace(/[^0-9.,]/g, '').slice(0, 5));
          }}
          placeholder="0"
          keyboardType="decimal-pad"
          inputMode="decimal"
          suffix="units"
          hint={
            doseText.trim()
              ? parseUnits(doseText) === null
                ? `Between 0 and ${DOSE_MAX} units.`
                : past
                  ? 'Saved at the meal’s time as a bolus.'
                  : 'Saved with the meal as a bolus.'
              : 'Optional. Leave blank to log none.'
          }
        />
      </View>

      {past && d.dose.enabled && (
        <Notes
          notes={[
            {
              tone: 'info',
              text: 'This meal is being logged after the fact, so no dose is worked out for it. Enter what you took at the time; both are saved at the meal’s time.',
            },
          ]}
        />
      )}
      {standingLow && (
        <Notes
          notes={[
            {
              tone: 'danger',
              text: `Your last reading was ${show(standingLow.mgdl)} ${unitLabel(unit)} ${timeAgo(standingLow.at, now)} and nothing newer is logged. Recheck before taking insulin for food.`,
            },
          ]}
        />
      )}
      {result?.status === 'low' && <Notes notes={result.notes} />}
      {result?.status === 'ok' && (
        <View style={s.math}>
          <Type kind="eyebrow">From your ratios</Type>
          <Line
            label="Carbs"
            detail={`${carbs} g${d.carbBasis === 'net' ? ' net' : ''} ÷ ${formatUnits(result.icr)} g per unit${
              bySlot
                ? d.dose.icrByMeal[meal.mealType]
                  ? ` · your ${meal.mealType.toLowerCase()} ratio`
                  : ' · your everyday ratio'
                : ''
            }`}
            value={`${formatUnits(Math.round(result.carbUnits * 100) / 100)} u`}
          />
          {bySlot && (
            <View style={{ gap: 6 }}>
              <Type kind="caption">
                Your ratio changes by meal. This one is counted as {meal.mealType.toLowerCase()},
                going by the clock.
              </Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {slots.map((slot) => (
                  <Choice
                    key={slot}
                    label={slot}
                    selected={meal.mealType === slot}
                    onPress={() => onMealType(slot)}
                  />
                ))}
              </View>
            </View>
          )}
          {glucose !== null && d.dose.isf !== null && (
            <Line
              label="Correction"
              detail={`${show(glucose)} to ${show(d.dose.target)} ${unitLabel(unit)}`}
              value={signed(result.correctionUnits)}
            />
          )}
          {result.iobUsed > 0.005 && (
            <Line label="Insulin still active" value={signed(-result.iobUsed)} />
          )}
          <Divider />
          <View style={s.line}>
            <View style={{ flex: 1 }}>
              <Type style={{ fontFamily: f.bold, fontSize: 15 }}>Works out to</Type>
              {result.range && (
                <Type kind="caption">
                  {formatUnits(result.range.min)}–{formatUnits(result.range.max)} u across the
                  likely carb range
                </Type>
              )}
            </View>
            <Type style={s.suggested}>
              {formatUnits(result.suggested)}
              <Type style={s.suggestedUnit}> u</Type>
            </Type>
          </View>
          <Notes notes={result.notes} />
          {stale && (
            <Notes
              notes={[
                {
                  tone: 'warn',
                  text: `You tapped in ${formatUnits(picked)} u before this changed. It now works out to ${formatUnits(result.suggested)} u, and the insulin field still says ${formatUnits(picked)} u.`,
                },
              ]}
            />
          )}
          {result.suggested > 0 && parseUnits(doseText) !== result.suggested && (
            <Button
              label={`Log ${formatUnits(result.suggested)} u with this meal`}
              variant="secondary"
              size="sm"
              onPress={() => {
                tap();
                setPicked(result.suggested);
                onDose(formatUnits(result.suggested));
              }}
              style={{ alignSelf: 'flex-start' }}
            />
          )}
          <Type kind="caption">
            Arithmetic on the ratios you entered, rounded to your {formatUnits(d.dose.increment)} u
            step. It can’t see exercise, illness or a carb count that’s off. You decide the dose.
          </Type>
        </View>
      )}
      {!d.dose.enabled && d.mode === 'type1' && (
        <TextLink
          label="Set up the dose helper with your own ratios"
          onPress={() => router.navigate('/settings')}
        />
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  math: { gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lineValue: { fontFamily: f.mono, fontSize: 13, color: c.ink },
  suggested: {
    fontFamily: f.display,
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: -0.8,
    color: c.ink,
  },
  suggestedUnit: { fontFamily: f.display, fontSize: 22, color: c.muted },
  note: { flexDirection: 'row', gap: 8, borderRadius: radius.sm },
});
