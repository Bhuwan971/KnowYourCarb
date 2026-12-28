import React from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Droplet, Syringe, Utensils } from 'lucide-react-native';
import { colors as c, fonts as f, zoneColors } from '../lib/theme';
import { totalCarbs } from '../lib/model';
import {
  contextLabels,
  formatGlucose,
  GlucoseUnit,
  Targets,
  unitLabel,
  zoneLabels,
  zoneOf,
} from '../lib/glucose';
import { formatUnits } from '../lib/insulin';
import type { TimelineEvent } from '../lib/insights';
import { FoodPhoto, Type } from './ui';
import { PressableScale } from './PressableScale';

export const clockTime = (at: number | string) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function Row({
  event,
  unit,
  targets,
  last,
}: {
  event: TimelineEvent;
  unit: GlucoseUnit;
  targets: Targets;
  last: boolean;
}) {
  let bubble: React.ReactNode;
  let title: string;
  let detail: string | undefined;
  let value: string;
  let valueUnit: string;
  let valueColor: string = c.ink;
  let label: string;
  let open: () => void;
  if (event.kind === 'glucose') {
    const zone = zoneOf(event.reading.mgdl, targets);
    const tone = zoneColors[zone];
    bubble = (
      <View style={[s.bubble, { backgroundColor: tone.tint }]}>
        <Droplet size={17} color={tone.ink} strokeWidth={2} />
      </View>
    );
    title = event.reading.context ? contextLabels[event.reading.context] : 'Glucose';
    detail = [zoneLabels[zone], event.reading.note].filter(Boolean).join(' · ');
    value = formatGlucose(event.reading.mgdl, unit);
    valueUnit = unitLabel(unit);
    valueColor = tone.ink;
    label = `Glucose ${value} ${valueUnit}, ${zoneLabels[zone]}, ${clockTime(event.at)}`;
    open = () => router.navigate({ pathname: '/glucose', params: { id: event.reading.id } });
  } else if (event.kind === 'insulin') {
    bubble = (
      <View style={[s.bubble, { backgroundColor: c.insulinTint }]}>
        <Syringe size={17} color={c.insulin} strokeWidth={2} />
      </View>
    );
    title = event.dose.kind === 'basal' ? 'Basal insulin' : 'Bolus insulin';
    detail =
      event.dose.note ||
      (event.dose.reason === 'correction'
        ? 'Correction'
        : event.dose.reason === 'meal'
          ? 'For a meal'
          : event.dose.reason === 'both'
            ? 'Meal and correction'
            : undefined);
    value = formatUnits(event.dose.units);
    valueUnit = 'units';
    label = `${title} ${value} units, ${clockTime(event.at)}`;
    open = () => router.navigate({ pathname: '/insulin', params: { id: event.dose.id } });
  } else {
    const meal = event.meal;
    bubble = meal.photo ? (
      <View style={[s.bubble, { overflow: 'hidden' }]}>
        <FoodPhoto uri={meal.photo} />
      </View>
    ) : (
      <View style={[s.bubble, { backgroundColor: c.sage }]}>
        <Utensils size={16} color={c.moss} strokeWidth={2} />
      </View>
    );
    title = meal.title || meal.mealType;
    detail = `${meal.mealType} · ${meal.items.length} ${meal.items.length === 1 ? 'food' : 'foods'}`;
    value = String(totalCarbs(meal.items));
    valueUnit = 'g carbs';
    label = `Open ${title}`;
    open = () => router.navigate(`/memory/${meal.id}`);
  }
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={open}
      style={s.row}
      hoverStyle={{ backgroundColor: c.surfaceAlt }}
    >
      <Type style={s.time}>{clockTime(event.at)}</Type>
      <View style={s.rail}>
        {bubble}
        {!last && <View style={s.line} />}
      </View>
      <View style={s.body}>
        <View style={{ flex: 1, gap: 1 }}>
          <Type numberOfLines={2} style={{ fontFamily: f.bold, fontSize: 15, lineHeight: 20 }}>
            {title}
          </Type>
          {detail ? (
            <Type kind="caption" numberOfLines={1}>
              {detail}
            </Type>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Type style={[s.value, { color: valueColor }]}>{value}</Type>
          <Type style={s.valueUnit}>{valueUnit}</Type>
        </View>
      </View>
    </PressableScale>
  );
}

export function Timeline({
  events,
  unit,
  targets,
}: {
  events: TimelineEvent[];
  unit: GlucoseUnit;
  targets: Targets;
}) {
  return (
    <View>
      {events.map((event, index) => (
        <Row
          key={`${event.kind}-${event.kind === 'meal' ? event.meal.id : event.kind === 'glucose' ? event.reading.id : event.dose.id}`}
          event={event}
          unit={unit}
          targets={targets}
          last={index === events.length - 1}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 6,
    marginHorizontal: -6,
  },
  time: {
    width: 62,
    paddingTop: 19,
    fontFamily: f.monoRegular,
    fontSize: 11,
    lineHeight: 14,
    color: c.muted,
    textAlign: 'right',
  },
  rail: { alignItems: 'center', paddingTop: 8, width: 40 },
  line: { flex: 1, width: 1, backgroundColor: c.line, marginTop: 4, marginBottom: -4 },
  bubble: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 62,
    paddingVertical: 8,
  },
  value: {
    fontFamily: f.heavy,
    fontSize: 18,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  valueUnit: { fontFamily: f.monoRegular, fontSize: 10, lineHeight: 13, color: c.muted },
});
