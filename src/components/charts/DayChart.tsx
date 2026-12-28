import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { colors as c, fonts as f, radius, shadow, zoneColors } from '../../lib/theme';
import {
  formatGlucose,
  GlucoseReading,
  GlucoseUnit,
  Targets,
  unitLabel,
  zoneLabels,
  zoneOf,
} from '../../lib/glucose';
import type { Meal } from '../../lib/model';
import { totalCarbs } from '../../lib/model';
import type { InsulinDose } from '../../lib/insulin';
import { formatUnits } from '../../lib/insulin';
import { Type } from '../ui';

const HOUR = 3_600_000;
const clock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const hourLabel = (t: number) => {
  const h = new Date(t).getHours();
  return h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`;
};

type Mark =
  | { kind: 'glucose'; x: number; y: number; t: number; reading: GlucoseReading }
  | { kind: 'meal'; x: number; y: number; t: number; meal: Meal }
  | { kind: 'insulin'; x: number; y: number; t: number; dose: InsulinDose };

// Glucose across a span of time against the target band, with meals and insulin on a lane below.
// Zone is carried by position against the band, marker shape and the tooltip's words, never by
// colour alone.
export function DayChart({
  readings,
  meals = [],
  doses = [],
  from,
  to,
  targets,
  unit,
  dark = false,
  height = 190,
  now,
  emptyText = 'No readings in this window yet',
}: {
  readings: GlucoseReading[];
  meals?: Meal[];
  doses?: InsulinDose[];
  from: number;
  to: number;
  targets: Targets;
  unit: GlucoseUnit;
  dark?: boolean;
  height?: number;
  now?: number;
  emptyText?: string;
}) {
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const ink = dark ? c.pineMuted : c.muted;
  const grid = dark ? c.pineLine : c.lineSoft;
  const surface = dark ? c.pine : c.surface;
  const pad = { left: 34, right: 10, top: 12, lane: 34, bottom: 20 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.lane - pad.bottom;

  const model = useMemo(() => {
    const inWindow = readings
      .filter((r) => {
        const t = Date.parse(r.at);
        return t >= from && t <= to;
      })
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const top = Math.max(260, ...inWindow.map((r) => Math.ceil((r.mgdl + 20) / 50) * 50));
    const max = Math.min(top, 420);
    const min = 40;
    const x = (t: number) => pad.left + ((t - from) / (to - from)) * plotW;
    const y = (mgdl: number) =>
      pad.top + (1 - (Math.min(max, Math.max(min, mgdl)) - min) / (max - min)) * plotH;
    const marks: Mark[] = inWindow.map((reading) => ({
      kind: 'glucose',
      t: Date.parse(reading.at),
      x: x(Date.parse(reading.at)),
      y: y(reading.mgdl),
      reading,
    }));
    // Meals and insulin sit on their own rows, since a bolus usually lands minutes from its meal.
    const laneY = pad.top + plotH + 11;
    const doseY = laneY + 15;
    for (const meal of meals) {
      const t = Date.parse(meal.createdAt);
      if (meal.source !== 'sample' && t >= from && t <= to)
        marks.push({ kind: 'meal', t, x: x(t), y: laneY, meal });
    }
    for (const dose of doses) {
      const t = Date.parse(dose.at);
      if (t >= from && t <= to) marks.push({ kind: 'insulin', t, x: x(t), y: doseY, dose });
    }
    // Join readings only when they are close enough for a line between them to mean something.
    const segments: string[] = [];
    let path = '';
    const glucose = marks.filter((m) => m.kind === 'glucose');
    glucose.forEach((m, i) => {
      const previous = glucose[i - 1];
      if (previous && m.t - previous.t <= 4 * HOUR) path += ` L${m.x.toFixed(1)} ${m.y.toFixed(1)}`;
      else {
        if (path.includes('L')) segments.push(path);
        path = `M${m.x.toFixed(1)} ${m.y.toFixed(1)}`;
      }
    });
    if (path.includes('L')) segments.push(path);
    const span = to - from;
    const step = span <= 8 * HOUR ? 2 * HOUR : span <= 14 * HOUR ? 3 * HOUR : 6 * HOUR;
    const first = new Date(from);
    first.setMinutes(0, 0, 0);
    const ticks: number[] = [];
    for (let t = first.getTime(); t <= to; t += HOUR) {
      const h = new Date(t).getHours();
      if (t >= from && h % (step / HOUR) === 0) ticks.push(t);
    }
    return { marks, segments, x, y, ticks, count: inWindow.length, laneY };
    // pad is constant; plot size follows width and height.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readings, meals, doses, from, to, plotW, plotH]);

  const key = (m: Mark) =>
    m.kind === 'glucose'
      ? `g${m.reading.id}`
      : m.kind === 'meal'
        ? `m${m.meal.id}`
        : `i${m.dose.id}`;
  const active = model.marks.find((m) => key(m) === selected) ?? null;
  const bandTop = model.y(targets.targetHigh);
  const bandBottom = model.y(targets.targetLow);
  const describe = (m: Mark) =>
    m.kind === 'glucose'
      ? {
          title: `${formatGlucose(m.reading.mgdl, unit)} ${unitLabel(unit)}`,
          detail: `${zoneLabels[zoneOf(m.reading.mgdl, targets)]} · ${clock(m.t)}`,
        }
      : m.kind === 'meal'
        ? {
            title: `${totalCarbs(m.meal.items)} g carbs`,
            detail: `${m.meal.title || m.meal.mealType} · ${clock(m.t)}`,
          }
        : {
            title: `${formatUnits(m.dose.units)} u ${m.dose.kind}`,
            detail: `Insulin · ${clock(m.t)}`,
          };
  const tip = active ? describe(active) : null;
  const tipWidth = 168;

  return (
    <View
      onLayout={onLayout}
      style={{ height }}
      accessibilityRole="image"
      accessibilityLabel={
        model.count
          ? `Glucose chart with ${model.count} ${model.count === 1 ? 'reading' : 'readings'} between ${clock(from)} and ${clock(to)}. Target range ${formatGlucose(targets.targetLow, unit)} to ${formatGlucose(targets.targetHigh, unit)} ${unitLabel(unit)}.`
          : emptyText
      }
    >
      {width > 0 && (
        <>
          <Svg width={width} height={height}>
            <Rect
              x={pad.left}
              y={bandTop}
              width={plotW}
              height={Math.max(0, bandBottom - bandTop)}
              rx={6}
              fill={dark ? c.inRangeGlow : zoneColors.inRange.mark}
              opacity={dark ? 0.13 : 0.1}
            />
            {[targets.targetHigh, targets.targetLow].map((value) => (
              <Line
                key={value}
                x1={pad.left}
                x2={pad.left + plotW}
                y1={model.y(value)}
                y2={model.y(value)}
                stroke={grid}
                strokeWidth={1}
              />
            ))}
            <Line
              x1={pad.left}
              x2={pad.left + plotW}
              y1={pad.top + plotH}
              y2={pad.top + plotH}
              stroke={grid}
              strokeWidth={1}
            />
            {now !== undefined && now > from && now < to && (
              <Line
                x1={model.x(now)}
                x2={model.x(now)}
                y1={pad.top}
                y2={pad.top + plotH}
                stroke={ink}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            )}
            {model.segments.map((d) => (
              <Path
                key={d}
                d={d}
                stroke={dark ? 'rgba(255,252,246,0.38)' : c.faint}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                fill="none"
              />
            ))}
            {model.marks.map((m) => {
              const on = key(m) === selected;
              if (m.kind === 'meal')
                return (
                  <Rect
                    key={key(m)}
                    x={m.x - 4}
                    y={m.y - 5.5}
                    width={8}
                    height={11}
                    rx={3}
                    fill={dark ? c.lime : c.moss}
                    stroke={surface}
                    strokeWidth={on ? 0 : 1.5}
                  />
                );
              if (m.kind === 'insulin')
                return (
                  <Path
                    key={key(m)}
                    d={`M${m.x} ${m.y - 5.5} L${m.x + 5.5} ${m.y} L${m.x} ${m.y + 5.5} L${m.x - 5.5} ${m.y} Z`}
                    fill={dark ? c.insulinGlow : c.insulin}
                    stroke={surface}
                    strokeWidth={on ? 0 : 1.5}
                  />
                );
              const zone = zoneOf(m.reading.mgdl, targets);
              const fill = dark ? zoneColors[zone].glow : zoneColors[zone].mark;
              const r = on ? 7 : 5.5;
              if (zone === 'inRange')
                return (
                  <Circle
                    key={key(m)}
                    cx={m.x}
                    cy={m.y}
                    r={r}
                    fill={fill}
                    stroke={surface}
                    strokeWidth={2}
                  />
                );
              // Triangles point the way glucose has gone: down for lows, up for highs.
              const up = zone === 'high' || zone === 'veryHigh';
              const k = r + 1.5;
              const d = up
                ? `M${m.x} ${m.y - k} L${m.x + k} ${m.y + k * 0.8} L${m.x - k} ${m.y + k * 0.8} Z`
                : `M${m.x} ${m.y + k} L${m.x + k} ${m.y - k * 0.8} L${m.x - k} ${m.y - k * 0.8} Z`;
              return (
                <Path
                  key={key(m)}
                  d={d}
                  fill={fill}
                  stroke={surface}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              );
            })}
          </Svg>
          {[targets.targetHigh, targets.targetLow].map((value) => (
            <Type
              key={value}
              style={[
                s.axis,
                { color: ink, top: model.y(value) - 7, left: 0, width: pad.left - 6 },
              ]}
            >
              {formatGlucose(value, unit)}
            </Type>
          ))}
          {model.ticks.map((t) => (
            <Type
              key={t}
              style={[
                s.axis,
                {
                  color: ink,
                  top: height - 15,
                  left: model.x(t) - 18,
                  width: 36,
                  textAlign: 'center',
                },
              ]}
            >
              {hourLabel(t)}
            </Type>
          ))}
          {!model.count && (
            <View
              pointerEvents="none"
              style={[s.empty, { top: pad.top, height: plotH, left: pad.left }]}
            >
              <Type kind="caption" style={{ color: ink }}>
                {emptyText}
              </Type>
            </View>
          )}
          {model.marks.map((m) => {
            const info = describe(m);
            return (
              <Pressable
                key={key(m)}
                accessibilityRole="button"
                accessibilityLabel={`${info.title}, ${info.detail}`}
                onPress={() => setSelected(selected === key(m) ? null : key(m))}
                onHoverIn={() => setSelected(key(m))}
                onHoverOut={() => setSelected((current) => (current === key(m) ? null : current))}
                style={[s.hit, { left: m.x - 14, top: m.y - 14 }]}
              />
            );
          })}
          {active && tip && (
            <View
              pointerEvents="none"
              style={[
                s.tip,
                {
                  width: tipWidth,
                  left: Math.min(Math.max(0, active.x - tipWidth / 2), width - tipWidth),
                  top: active.y > 78 ? active.y - 64 : active.y + 16,
                },
              ]}
            >
              <Type style={s.tipTitle}>{tip.title}</Type>
              <Type numberOfLines={1} style={s.tipDetail}>
                {tip.detail}
              </Type>
            </View>
          )}
        </>
      )}
    </View>
  );
}

export function ChartLegend({
  dark = false,
  insulin = true,
}: {
  dark?: boolean;
  insulin?: boolean;
}) {
  const ink = dark ? c.pineMuted : c.muted;
  const item = (label: string, swatch: React.ReactNode) => (
    <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {swatch}
      <Type style={{ fontSize: 11, lineHeight: 14, color: ink, fontFamily: f.medium }}>
        {label}
      </Type>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
      {item(
        'Target range',
        <View
          style={{
            width: 14,
            height: 8,
            borderRadius: 3,
            backgroundColor: dark ? 'rgba(143,227,181,0.3)' : c.inRangeTint,
          }}
        />,
      )}
      {item(
        'Meal',
        <View
          style={{ width: 7, height: 11, borderRadius: 3, backgroundColor: dark ? c.lime : c.moss }}
        />,
      )}
      {insulin &&
        item(
          'Insulin',
          <View
            style={{
              width: 8,
              height: 8,
              transform: [{ rotate: '45deg' }],
              backgroundColor: dark ? c.insulinGlow : c.insulin,
            }}
          />,
        )}
    </View>
  );
}

const s = StyleSheet.create({
  axis: {
    position: 'absolute',
    fontFamily: f.monoRegular,
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'right',
  },
  empty: { position: 'absolute', right: 10, alignItems: 'center', justifyContent: 'center' },
  hit: { position: 'absolute', width: 28, height: 28, borderRadius: 14 },
  tip: {
    position: 'absolute',
    backgroundColor: c.ink,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...shadow.float,
  },
  tipTitle: { color: c.surface, fontFamily: f.bold, fontSize: 13, lineHeight: 17 },
  tipDetail: { color: 'rgba(255,252,246,0.7)', fontSize: 11, lineHeight: 15 },
});
