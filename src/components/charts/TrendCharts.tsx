import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { colors as c, fonts as f, radius, shadow, zoneColors } from '../../lib/theme';
import {
  formatGlucose,
  GlucoseReading,
  GlucoseStats,
  GlucoseUnit,
  Targets,
  unitLabel,
  Zone,
  zoneLabels,
  zoneOf,
  zones,
} from '../../lib/glucose';
import { Type } from '../ui';

const percent = (share: number) => (share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`);

// International consensus goals for most adults with type 1 or type 2 diabetes (Battelino 2019).
// The low and high goals count the very low and very high rows too.
const goals: Record<Zone, string> = {
  veryLow: 'goal <1%',
  low: 'goal <4%',
  inRange: 'goal >70%',
  high: 'goal <25%',
  veryHigh: 'goal <5%',
};

function Swatch({ zone, dark }: { zone: Zone; dark: boolean }) {
  const color = dark ? zoneColors[zone].glow : zoneColors[zone].mark;
  // Shape repeats what colour says: down for lows, round for in range, up for highs.
  if (zone === 'inRange')
    return <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
  const up = zone === 'high' || zone === 'veryHigh';
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderLeftWidth: 5.5,
        borderRightWidth: 5.5,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
        ...(up
          ? { borderBottomWidth: 9, borderBottomColor: color }
          : { borderTopWidth: 9, borderTopColor: color }),
      }}
    />
  );
}

// Share of readings in each zone as one bar, read left (low) to right (high), with the numbers
// spelled out underneath so nothing depends on telling the colours apart.
export function ZoneBar({
  stats,
  targets,
  unit,
  dark = false,
  compact = false,
}: {
  stats: GlucoseStats;
  targets: Targets;
  unit: GlucoseUnit;
  dark?: boolean;
  // Just the bar, for places where the numbers are already spelled out beside it.
  compact?: boolean;
}) {
  const show = (mgdl: number) => formatGlucose(mgdl, unit);
  const bounds: Record<Zone, string> = {
    veryLow: `under ${show(54)}`,
    low: `${show(54)}–${show(targets.targetLow)}`,
    inRange: `${show(targets.targetLow)}–${show(targets.targetHigh)}`,
    high: `${show(targets.targetHigh)}–${show(250)}`,
    veryHigh: `over ${show(250)}`,
  };
  const ink = dark ? c.surface : c.ink;
  const soft = dark ? c.pineMuted : c.muted;
  return (
    <View style={{ gap: 16 }}>
      <View
        accessibilityRole="image"
        accessibilityLabel={zones
          .map((zone) => `${zoneLabels[zone]} ${percent(stats.share[zone])}`)
          .join(', ')}
        style={s.bar}
      >
        {zones
          .filter((zone) => stats.share[zone] > 0)
          .map((zone) => (
            <View
              key={zone}
              style={{
                flexGrow: stats.share[zone],
                flexBasis: 0,
                minWidth: 5,
                borderRadius: 4,
                backgroundColor: dark ? zoneColors[zone].glow : zoneColors[zone].mark,
              }}
            />
          ))}
      </View>
      <View style={[{ gap: 9 }, compact && { display: 'none' }]}>
        {[...zones].reverse().map((zone) => (
          <View key={zone} style={s.zoneRow}>
            <View style={{ width: 14, alignItems: 'center' }}>
              <Swatch zone={zone} dark={dark} />
            </View>
            <View style={{ flex: 1 }}>
              <Type
                numberOfLines={1}
                style={{ fontSize: 14, lineHeight: 19, fontFamily: f.medium, color: ink }}
              >
                {zoneLabels[zone]} <Type style={{ fontSize: 12, color: soft }}>{bounds[zone]}</Type>
              </Type>
            </View>
            <Type style={[s.goal, { color: soft }]}>{goals[zone]}</Type>
            <Type style={[s.zoneValue, { color: ink }]}>{percent(stats.share[zone])}</Type>
          </View>
        ))}
      </View>
    </View>
  );
}

const hourName = (h: number) =>
  h % 24 === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`;
const quantile = (sorted: number[], q: number) => {
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
};

// Every reading in the period folded onto one 24-hour day: dots are single readings, the line is
// the median for each two-hour window and the shading spans the middle half of readings.
export function ModalDay({
  readings,
  targets,
  unit,
  height = 220,
}: {
  readings: GlucoseReading[];
  targets: Targets;
  unit: GlucoseUnit;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const pad = { left: 34, right: 10, top: 12, bottom: 22 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const model = useMemo(() => {
    const top = Math.max(260, ...readings.map((r) => Math.ceil((r.mgdl + 20) / 50) * 50));
    const max = Math.min(top, 420);
    const min = 40;
    const x = (hours: number) => pad.left + (hours / 24) * plotW;
    const y = (mgdl: number) =>
      pad.top + (1 - (Math.min(max, Math.max(min, mgdl)) - min) / (max - min)) * plotH;
    const dots = readings.map((r) => {
      const d = new Date(r.at);
      return { id: r.id, hours: d.getHours() + d.getMinutes() / 60, mgdl: r.mgdl };
    });
    const buckets = Array.from({ length: 12 }, (_, i) => {
      const values = dots
        .filter((dot) => Math.floor(dot.hours / 2) === i)
        .map((dot) => dot.mgdl)
        .sort((a, b) => a - b);
      return {
        index: i,
        from: i * 2,
        count: values.length,
        median: values.length ? quantile(values, 0.5) : null,
        q1: values.length >= 4 ? quantile(values, 0.25) : null,
        q3: values.length >= 4 ? quantile(values, 0.75) : null,
      };
    });
    const withMedian = buckets.filter((b) => b.count >= 2);
    const line = withMedian
      .map((b, i) => `${i ? 'L' : 'M'}${x(b.from + 1).toFixed(1)} ${y(b.median!).toFixed(1)}`)
      .join(' ');
    const banded = buckets.filter((b) => b.q1 !== null);
    // Shade only across neighbouring windows; a gap in the day is a gap in the band.
    const bands: string[] = [];
    let run: typeof banded = [];
    const flush = () => {
      if (run.length >= 2)
        bands.push(
          `${run.map((b, i) => `${i ? 'L' : 'M'}${x(b.from + 1).toFixed(1)} ${y(b.q3!).toFixed(1)}`).join(' ')} ${[
            ...run,
          ]
            .reverse()
            .map((b) => `L${x(b.from + 1).toFixed(1)} ${y(b.q1!).toFixed(1)}`)
            .join(' ')} Z`,
        );
      run = [];
    };
    for (const b of banded) {
      if (run.length && b.index !== run[run.length - 1].index + 1) flush();
      run.push(b);
    }
    flush();
    return { dots, buckets, line, bands, x, y, medians: withMedian };
    // pad is constant; plot size follows width and height.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readings, plotW, plotH]);
  const active = selected === null ? null : model.buckets[selected];
  const tipWidth = 176;
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ height }}
      accessibilityRole="image"
      accessibilityLabel={`Glucose by time of day from ${readings.length} readings. ${model.medians
        .map(
          (b) =>
            `${hourName(b.from)} to ${hourName(b.from + 2)} median ${formatGlucose(b.median!, unit)}`,
        )
        .join(', ')}.`}
    >
      {width > 0 && (
        <>
          <Svg width={width} height={height}>
            <Rect
              x={pad.left}
              y={model.y(targets.targetHigh)}
              width={plotW}
              height={Math.max(0, model.y(targets.targetLow) - model.y(targets.targetHigh))}
              rx={6}
              fill={zoneColors.inRange.mark}
              opacity={0.1}
            />
            {[targets.targetHigh, targets.targetLow].map((value) => (
              <Line
                key={value}
                x1={pad.left}
                x2={pad.left + plotW}
                y1={model.y(value)}
                y2={model.y(value)}
                stroke={c.lineSoft}
                strokeWidth={1}
              />
            ))}
            <Line
              x1={pad.left}
              x2={pad.left + plotW}
              y1={pad.top + plotH}
              y2={pad.top + plotH}
              stroke={c.line}
              strokeWidth={1}
            />
            {active && (
              <Rect
                x={model.x(active.from)}
                y={pad.top}
                width={plotW / 12}
                height={plotH}
                fill={c.ink}
                opacity={0.05}
              />
            )}
            {model.bands.map((d) => (
              <Path key={d} d={d} fill={c.pine} opacity={0.1} />
            ))}
            {model.dots.map((dot) => (
              <Circle
                key={dot.id}
                cx={model.x(dot.hours)}
                cy={model.y(dot.mgdl)}
                r={2.5}
                fill={zoneColors[zoneOf(dot.mgdl, targets)].mark}
                opacity={0.55}
              />
            ))}
            {model.line ? (
              <Path
                d={model.line}
                stroke={c.pine}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                fill="none"
              />
            ) : null}
            {model.medians.map((b) => (
              <Circle
                key={b.index}
                cx={model.x(b.from + 1)}
                cy={model.y(b.median!)}
                r={selected === b.index ? 5 : 3.5}
                fill={c.pine}
                stroke={c.surface}
                strokeWidth={2}
              />
            ))}
          </Svg>
          {[targets.targetHigh, targets.targetLow].map((value) => (
            <Type key={value} style={[s.axis, { top: model.y(value) - 7, left: 0, width: 28 }]}>
              {formatGlucose(value, unit)}
            </Type>
          ))}
          {[0, 6, 12, 18, 24].map((h) => (
            <Type
              key={h}
              style={[
                s.axis,
                {
                  top: height - 16,
                  left: Math.min(model.x(h) - 18, width - 36),
                  width: 36,
                  textAlign: 'center',
                },
              ]}
            >
              {hourName(h)}
            </Type>
          ))}
          {model.buckets.map((b) => (
            <Pressable
              key={b.index}
              accessibilityRole="button"
              accessibilityLabel={
                b.count
                  ? `${hourName(b.from)} to ${hourName(b.from + 2)}: median ${formatGlucose(b.median!, unit)} ${unitLabel(unit)} from ${b.count} readings`
                  : `${hourName(b.from)} to ${hourName(b.from + 2)}: no readings`
              }
              onPress={() => setSelected(selected === b.index ? null : b.index)}
              onHoverIn={() => setSelected(b.index)}
              onHoverOut={() => setSelected((current) => (current === b.index ? null : current))}
              style={{
                position: 'absolute',
                left: model.x(b.from),
                top: pad.top,
                width: plotW / 12,
                height: plotH,
              }}
            />
          ))}
          {active && (
            <View
              pointerEvents="none"
              style={[
                s.tip,
                {
                  width: tipWidth,
                  left: Math.min(
                    Math.max(0, model.x(active.from + 1) - tipWidth / 2),
                    width - tipWidth,
                  ),
                  top: 0,
                },
              ]}
            >
              <Type style={s.tipTitle}>
                {active.median === null
                  ? 'No readings'
                  : `Median ${formatGlucose(active.median, unit)} ${unitLabel(unit)}`}
              </Type>
              <Type numberOfLines={1} style={s.tipDetail}>
                {hourName(active.from)}–{hourName(active.from + 2)} · {active.count}{' '}
                {active.count === 1 ? 'reading' : 'readings'}
                {active.q1 !== null
                  ? ` · ${formatGlucose(active.q1, unit)}–${formatGlucose(active.q3!, unit)}`
                  : ''}
              </Type>
            </View>
          )}
        </>
      )}
    </View>
  );
}

export type Bar = { key: string; label: string; value: number; tip: string };

// One measure over time as thin bars. `mark` draws a reference line (a daily carb reference).
export function Bars({
  bars,
  unit,
  mark,
  color = c.moss,
  height = 150,
  describe,
}: {
  bars: Bar[];
  unit: string;
  mark?: number | null;
  color?: string;
  height?: number;
  describe: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const peak = Math.max(1, mark ?? 0, ...bars.map((b) => b.value));
  const top = Math.ceil(peak / 50) * 50 || 50;
  const plotH = height - 22;
  const active = bars.find((b) => b.key === selected) ?? null;
  const every = Math.max(1, Math.ceil(bars.length / 6));
  return (
    <View accessibilityRole="image" accessibilityLabel={describe} style={{ height }}>
      <View style={[s.barsPlot, { height: plotH }]}>
        <Type style={[s.axis, { top: -2, left: 0, textAlign: 'left' }]}>
          {top} {unit}
        </Type>
        {mark ? (
          <View style={[s.markLine, { bottom: (mark / top) * plotH }]}>
            <Type style={s.markLabel}>
              {mark} {unit}
            </Type>
          </View>
        ) : null}
        {bars.map((bar) => (
          <Pressable
            key={bar.key}
            accessibilityRole="button"
            accessibilityLabel={bar.tip}
            onPress={() => setSelected(selected === bar.key ? null : bar.key)}
            onHoverIn={() => setSelected(bar.key)}
            onHoverOut={() => setSelected((current) => (current === bar.key ? null : current))}
            style={s.barSlot}
          >
            <View
              style={{
                width: '100%',
                maxWidth: 22,
                height: bar.value > 0 ? Math.max(3, (bar.value / top) * plotH) : 0,
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
                backgroundColor: color,
                opacity: selected && selected !== bar.key ? 0.45 : 1,
              }}
            />
          </Pressable>
        ))}
      </View>
      <View style={s.barsAxis}>
        {bars.map((bar, i) =>
          i % every === 0 ? (
            <Type
              key={bar.key}
              numberOfLines={1}
              style={[s.barLabel, { left: `${((i + 0.5) / bars.length) * 100}%` }]}
            >
              {bar.label}
            </Type>
          ) : null,
        )}
      </View>
      {active && (
        <View pointerEvents="none" style={[s.tip, { top: 0, right: 0 }]}>
          <Type style={s.tipTitle}>{active.tip}</Type>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', height: 26, gap: 2, borderRadius: 6, overflow: 'hidden' },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goal: { fontFamily: f.monoRegular, fontSize: 10, lineHeight: 14, textAlign: 'right' },
  zoneValue: {
    fontFamily: f.display,
    fontSize: 22,
    lineHeight: 24,
    minWidth: 52,
    textAlign: 'right',
  },
  axis: {
    position: 'absolute',
    fontFamily: f.monoRegular,
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'right',
    color: c.muted,
  },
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
  barsPlot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: c.line,
  },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  barsAxis: { height: 22 },
  barLabel: {
    position: 'absolute',
    bottom: 0,
    width: 56,
    marginLeft: -28,
    textAlign: 'center',
    fontFamily: f.monoRegular,
    fontSize: 10,
    lineHeight: 14,
    color: c.muted,
  },
  markLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderTopColor: c.faint,
    borderStyle: 'dashed',
  },
  markLabel: {
    position: 'absolute',
    right: 0,
    top: -15,
    fontFamily: f.monoRegular,
    fontSize: 10,
    lineHeight: 14,
    color: c.muted,
  },
});
