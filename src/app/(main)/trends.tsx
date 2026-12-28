import React, { useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import {
  CircleAlert,
  CircleCheck,
  Droplet,
  FileText,
  Info,
  LucideIcon,
  Utensils,
} from 'lucide-react-native';
import { useApp } from '../../state/AppProvider';
import { localDay, Meal, MealType, totalCarbs, tracksGlucose } from '../../lib/model';
import { formatDelta, formatGlucose, glucoseStats, unitLabel, withinDays } from '../../lib/glucose';
import { dailyInsulin, formatUnits } from '../../lib/insulin';
import { mealImpact, Pattern, patterns } from '../../lib/insights';
import { colors as c, fonts as f, radius } from '../../lib/theme';
import { Button, Card, Divider, Segmented, Type } from '../../components/ui';
import { PressableScale } from '../../components/PressableScale';
import { PageHeading } from '../../components/Shell';
import { Bar, Bars, ModalDay, ZoneBar } from '../../components/charts/TrendCharts';

type Range = '7' | '14' | '30' | '90';

function Tile({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
}) {
  return (
    <Card padding={16} style={s.tile}>
      <Type kind="eyebrow">{label}</Type>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
        <Type style={s.tileValue}>{value}</Type>
        {unit ? <Type style={s.tileUnit}>{unit}</Type> : null}
      </View>
      {note ? <Type kind="caption">{note}</Type> : null}
    </Card>
  );
}

const patternTone: Record<Pattern['tone'], { ink: string; bg: string; icon: LucideIcon }> = {
  warn: { ink: c.high, bg: c.highTint, icon: CircleAlert },
  info: { ink: c.moss, bg: c.sage, icon: Info },
  good: { ink: c.inRange, bg: c.inRangeTint, icon: CircleCheck },
};

// Carbs per day across the period; ninety days are shown as weekly averages so bars stay legible.
function carbBars(meals: Meal[], days: number, now: Date): Bar[] {
  const totals = new Map<string, number>();
  for (const meal of meals)
    if (meal.source !== 'sample') {
      const key = localDay(meal.createdAt);
      totals.set(key, (totals.get(key) ?? 0) + totalCarbs(meal.items));
    }
  const list = Array.from({ length: days }, (_, i) => {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - (days - 1 - i));
    return { date, value: Math.round(totals.get(localDay(date)) ?? 0) };
  });
  const short = (date: Date) => date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  if (days <= 30)
    return list.map(({ date, value }) => ({
      key: localDay(date),
      label: days <= 7 ? date.toLocaleDateString([], { weekday: 'short' }) : short(date),
      value,
      tip: `${date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}: ${value} g`,
    }));
  const weeks: Bar[] = [];
  for (let i = list.length; i > 0; i -= 7) {
    const week = list.slice(Math.max(0, i - 7), i);
    const logged = week.filter((day) => day.value > 0);
    const value = logged.length
      ? Math.round(logged.reduce((sum, day) => sum + day.value, 0) / logged.length)
      : 0;
    weeks.unshift({
      key: localDay(week[0].date),
      label: short(week[0].date),
      value,
      tip: `Week of ${short(week[0].date)}: ${value} g a day on ${logged.length} logged ${logged.length === 1 ? 'day' : 'days'}`,
    });
  }
  return weeks;
}

export default function TrendsScreen() {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const { meals, readings, doses, settings } = useApp();
  const [range, setRange] = useState<Range>('14');
  const days = Number(range);
  const tracking = tracksGlucose(settings);
  const d = settings.diabetes;
  const unit = d.unit;

  const data = useMemo(() => {
    const now = new Date();
    const inReadings = withinDays(readings, days, now);
    const inDoses = withinDays(doses, days, now);
    const inMeals = withinDays(
      meals.filter((m) => m.source !== 'sample').map((m) => ({ ...m, at: m.createdAt })),
      days,
      now,
    );
    const bars = carbBars(inMeals, days, now);
    const loggedDays = new Set(inMeals.map((m) => localDay(m.createdAt))).size;
    const carbTotal = inMeals.reduce((sum, m) => sum + totalCarbs(m.items), 0);
    const slots = (['Breakfast', 'Lunch', 'Dinner', 'Snack'] as MealType[])
      .map((slot) => {
        const own = inMeals.filter((m) => m.mealType === slot);
        return {
          slot,
          count: own.length,
          mean: own.length
            ? Math.round(own.reduce((sum, m) => sum + totalCarbs(m.items), 0) / own.length)
            : 0,
        };
      })
      .filter((row) => row.count);
    const foods = new Map<string, number>();
    for (const meal of inMeals)
      for (const item of meal.items)
        foods.set(item.name, (foods.get(item.name) ?? 0) + item.carbs * item.servings);
    const topFoods = [...foods]
      .map(([name, carbs]) => ({ name, carbs: Math.round(carbs) }))
      .filter((food) => food.carbs > 0)
      .sort((a, b) => b.carbs - a.carbs)
      .slice(0, 6);
    const impacts = inMeals
      .map((m) => mealImpact(m, inReadings, inDoses))
      .filter((impact) => impact.rise !== null)
      .sort((a, b) => b.rise! - a.rise!);
    return {
      stats: glucoseStats(inReadings, d),
      readings: inReadings,
      insulin: dailyInsulin(inDoses, now),
      bars,
      loggedDays,
      carbsPerDay: loggedDays ? Math.round(carbTotal / loggedDays) : null,
      slots,
      topFoods,
      impacts,
      mealCount: inMeals.length,
      found: patterns({
        meals: inMeals,
        readings: inReadings,
        doses: inDoses,
        targets: d,
        unit,
      }),
    };
  }, [meals, readings, doses, days, d, unit]);

  const { stats } = data;
  const lows = stats.counts.low + stats.counts.veryLow;
  const period = `Last ${days} days`;
  const rangeControl = (
    <Segmented
      label="Period"
      value={range}
      onChange={setRange}
      options={[
        { key: '7', label: '7 d' },
        { key: '14', label: '14 d' },
        { key: '30', label: '30 d' },
        { key: '90', label: '90 d' },
      ]}
    />
  );

  const carbsCard = (
    <Card style={{ gap: 16 }}>
      <View style={s.cardHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Type kind="eyebrow">Carbs a day</Type>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Type style={s.cardValue}>{data.carbsPerDay ?? '—'}</Type>
            <Type style={s.tileUnit}>g average</Type>
          </View>
        </View>
        <Type kind="caption" style={{ textAlign: 'right' }}>
          {data.loggedDays} of {days} days{'\n'}with a meal logged
        </Type>
      </View>
      <Bars
        bars={data.bars}
        unit="g"
        mark={settings.goal}
        describe={`Carbs per day over the last ${days} days, averaging ${data.carbsPerDay ?? 0} grams on days with a meal logged.`}
      />
      {data.slots.length > 0 && (
        <>
          <Divider />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
            {data.slots.map((row) => (
              <View key={row.slot} style={{ gap: 2, minWidth: 92 }}>
                <Type kind="caption">{row.slot}</Type>
                <Type style={{ fontFamily: f.bold, fontSize: 15 }}>
                  {row.mean} g{' '}
                  <Type kind="caption">
                    avg · {row.count} {row.count === 1 ? 'meal' : 'meals'}
                  </Type>
                </Type>
              </View>
            ))}
          </View>
        </>
      )}
    </Card>
  );

  const foodsCard = data.topFoods.length > 0 && (
    <Card style={{ gap: 14 }}>
      <View style={{ gap: 2 }}>
        <Type kind="heading">Where the carbs came from</Type>
        <Type kind="small">Foods adding the most carbs over this period.</Type>
      </View>
      <View style={{ gap: 12 }}>
        {data.topFoods.map((food) => (
          <View key={food.name} style={{ gap: 5 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <Type numberOfLines={1} style={{ flex: 1, fontSize: 14, fontFamily: f.medium }}>
                {food.name}
              </Type>
              <Type style={{ fontFamily: f.mono, fontSize: 12, color: c.inkSoft }}>
                {food.carbs} g
              </Type>
            </View>
            <View style={s.track}>
              <View
                style={{
                  width: `${Math.max(2, (food.carbs / data.topFoods[0].carbs) * 100)}%`,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: c.moss,
                }}
              />
            </View>
          </View>
        ))}
      </View>
    </Card>
  );

  if (!tracking)
    return (
      <>
        <PageHeading eyebrow={period} title="Trends" action={wide ? rangeControl : undefined} />
        <View style={{ gap: 16, maxWidth: 900 }}>
          {!wide && rangeControl}
          {data.mealCount ? (
            <>
              {carbsCard}
              {foodsCard}
            </>
          ) : (
            <Card padding={28} style={{ alignItems: 'center', gap: 10 }}>
              <Utensils size={26} color={c.moss} strokeWidth={1.6} />
              <Type kind="heading" style={{ textAlign: 'center' }}>
                No meals in this period
              </Type>
              <Type kind="small" style={{ textAlign: 'center', maxWidth: 340 }}>
                Log a few meals and your daily carbs, meal averages and biggest carb sources show up
                here.
              </Type>
            </Card>
          )}
        </View>
      </>
    );

  const hero = stats.count ? (
    <Card tone="dark" padding={24} style={{ gap: 22, flex: wide ? 1.15 : undefined }}>
      <View style={{ gap: 4 }}>
        <Type kind="eyebrow" style={{ color: c.pineMuted }}>
          {stats.continuous ? 'Time in range' : 'Readings in range'}
        </Type>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <Type style={s.heroValue}>{Math.round(stats.share.inRange)}</Type>
          <Type style={s.heroPercent}>%</Type>
        </View>
        <Type style={{ fontSize: 13, lineHeight: 19, color: c.pineMuted }}>
          {stats.count} readings across {stats.days} {stats.days === 1 ? 'day' : 'days'}, between{' '}
          {formatGlucose(d.targetLow, unit)} and {formatGlucose(d.targetHigh, unit)}{' '}
          {unitLabel(unit)}.
          {stats.continuous
            ? ''
            : ' With finger-stick checks this is the share of readings, not of time.'}
        </Type>
      </View>
      <ZoneBar stats={stats} targets={d} unit={unit} dark />
      <Type style={{ fontSize: 11, lineHeight: 16, color: c.pineMuted }}>
        Ranges in {unitLabel(unit)}. Goals are the usual ones for adults with diabetes (low and high
        include the rows beyond them); yours may differ.
      </Type>
    </Card>
  ) : (
    <Card tone="dark" padding={28} style={{ gap: 12, flex: wide ? 1.15 : undefined }}>
      <Droplet size={26} color={c.lime} strokeWidth={1.6} />
      <Type kind="heading" style={{ color: c.surface }}>
        No readings in the last {days} days
      </Type>
      <Type style={{ fontSize: 14, lineHeight: 21, color: c.pineMuted, maxWidth: 380 }}>
        Log glucose a few times a day and this page fills in: time in range, your typical day, and
        what each meal did.
      </Type>
      <Button
        label="Log glucose"
        variant="lime"
        onPress={() => router.navigate('/glucose')}
        style={{ alignSelf: 'flex-start', marginTop: 4 }}
      />
    </Card>
  );

  const tiles = (
    <View style={[s.tiles, wide && { flex: 1 }]}>
      <Tile
        label="Average"
        value={stats.mean === null ? '—' : formatGlucose(stats.mean, unit)}
        unit={unitLabel(unit)}
        note={
          stats.lowest !== null
            ? `Lowest ${formatGlucose(stats.lowest, unit)}, highest ${formatGlucose(stats.highest!, unit)}`
            : undefined
        }
      />
      <Tile
        label="GMI"
        value={stats.gmi === null ? '—' : stats.gmi.toFixed(1)}
        unit={stats.gmi === null ? undefined : '%'}
        note={
          stats.gmi === null
            ? 'Needs 20 readings over 7 days'
            : stats.continuous
              ? 'A1c-style estimate from your average. A lab A1c can differ.'
              : 'A1c-style estimate. Rough when it comes from spot checks; a lab A1c can differ.'
        }
      />
      <Tile
        label="Variability"
        value={stats.cv === null ? '—' : String(Math.round(stats.cv))}
        unit={stats.cv === null ? undefined : '% CV'}
        note="36% or under is considered steady"
      />
      <Tile
        label="Lows"
        value={String(lows)}
        unit={lows === 1 ? 'reading' : 'readings'}
        note={`Under ${formatGlucose(d.targetLow, unit)} ${unitLabel(unit)}${stats.counts.veryLow ? `, ${stats.counts.veryLow} under ${formatGlucose(54, unit)}` : ''}`}
      />
    </View>
  );

  return (
    <>
      <PageHeading eyebrow={period} title="Trends" action={wide ? rangeControl : undefined} />
      <View style={{ gap: 16 }}>
        {!wide && rangeControl}
        <View style={wide ? { flexDirection: 'row', gap: 16, alignItems: 'stretch' } : { gap: 16 }}>
          {hero}
          {tiles}
        </View>

        {stats.count >= 6 && (
          <Card style={{ gap: 14 }}>
            <View style={{ gap: 2 }}>
              <Type kind="heading">A typical day</Type>
              <Type kind="small">
                Every reading folded onto one day. The line is the median for each two-hour window;
                the shading holds the middle half of readings.
              </Type>
            </View>
            <ModalDay readings={data.readings} targets={d} unit={unit} />
          </Card>
        )}

        <View
          style={wide ? { flexDirection: 'row', gap: 16, alignItems: 'flex-start' } : { gap: 16 }}
        >
          <View style={[{ gap: 16 }, wide && { flex: 1 }]}>
            <Card style={{ gap: 14 }}>
              <View style={{ gap: 2 }}>
                <Type kind="heading">Patterns</Type>
                <Type kind="small">
                  Observations from your own entries, for you and your care team.
                </Type>
              </View>
              {data.found.length ? (
                data.found.map((pattern) => {
                  const tone = patternTone[pattern.tone];
                  const Icon = tone.icon;
                  return (
                    <View key={pattern.id} style={s.pattern}>
                      <View style={[s.patternIcon, { backgroundColor: tone.bg }]}>
                        <Icon size={17} color={tone.ink} strokeWidth={2} />
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Type kind="subheading">{pattern.title}</Type>
                        <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
                          {pattern.body}
                        </Type>
                      </View>
                    </View>
                  );
                })
              ) : (
                <Type kind="small">
                  Nothing stands out yet. Patterns need a week or so of readings, ideally before and
                  about two hours after meals.
                </Type>
              )}
            </Card>

            {data.impacts.length > 0 && (
              <Card style={{ gap: 6 }}>
                <View style={{ gap: 2, marginBottom: 6 }}>
                  <Type kind="heading">What meals did</Type>
                  <Type kind="small">
                    The biggest changes from the reading before a meal to the one about two hours
                    after.
                  </Type>
                </View>
                {data.impacts.slice(0, 6).map((impact, i) => {
                  const rise = impact.rise!;
                  const tone =
                    rise >= 60
                      ? { bg: c.highTint, ink: c.high }
                      : rise <= -40
                        ? { bg: c.lowTint, ink: c.low }
                        : { bg: c.inRangeTint, ink: c.inRange };
                  return (
                    <React.Fragment key={impact.meal.id}>
                      {i > 0 && <Divider />}
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${impact.meal.title || impact.meal.mealType}`}
                        onPress={() => router.navigate(`/memory/${impact.meal.id}`)}
                        style={s.impact}
                        hoverStyle={{ backgroundColor: c.surfaceAlt }}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Type numberOfLines={1} style={{ fontFamily: f.bold, fontSize: 15 }}>
                            {impact.meal.title || impact.meal.mealType}
                          </Type>
                          <Type kind="caption" numberOfLines={1}>
                            {new Date(impact.meal.createdAt).toLocaleDateString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                            })}{' '}
                            · {Math.round(impact.carbs)} g
                            {impact.units ? ` · ${formatUnits(impact.units)} u` : ''} ·{' '}
                            {formatGlucose(impact.before!.mgdl, unit)} →{' '}
                            {formatGlucose(impact.after!.mgdl, unit)}
                          </Type>
                        </View>
                        <View style={[s.delta, { backgroundColor: tone.bg }]}>
                          <Type style={{ fontFamily: f.mono, fontSize: 12, color: tone.ink }}>
                            {formatDelta(rise, unit)}
                          </Type>
                        </View>
                      </PressableScale>
                    </React.Fragment>
                  );
                })}
              </Card>
            )}
          </View>

          <View style={[{ gap: 16 }, wide && { flex: 1 }]}>
            {carbsCard}
            {data.insulin && (
              <Card style={{ gap: 14 }}>
                <View style={s.cardHead}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Type kind="eyebrow">Insulin a day</Type>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                      <Type style={s.cardValue}>{formatUnits(data.insulin.total)}</Type>
                      <Type style={s.tileUnit}>units average</Type>
                    </View>
                  </View>
                  <Type kind="caption" style={{ textAlign: 'right' }}>
                    {data.insulin.days} {data.insulin.days === 1 ? 'day' : 'days'}
                    {'\n'}with a dose logged
                  </Type>
                </View>
                <View
                  accessibilityRole="image"
                  accessibilityLabel={`Bolus ${formatUnits(data.insulin.bolus)} units, basal ${formatUnits(data.insulin.basal)} units per day`}
                  style={s.split}
                >
                  {data.insulin.bolus > 0 && (
                    <View
                      style={{
                        flexGrow: data.insulin.bolus,
                        flexBasis: 0,
                        borderRadius: 4,
                        backgroundColor: c.insulin,
                      }}
                    />
                  )}
                  {data.insulin.basal > 0 && (
                    <View
                      style={{
                        flexGrow: data.insulin.basal,
                        flexBasis: 0,
                        borderRadius: 4,
                        backgroundColor: c.insulinGlow,
                      }}
                    />
                  )}
                </View>
                <View style={{ flexDirection: 'row', gap: 24 }}>
                  {[
                    { label: 'Bolus', value: data.insulin.bolus, color: c.insulin },
                    { label: 'Basal', value: data.insulin.basal, color: c.insulinGlow },
                  ].map((part) => (
                    <View
                      key={part.label}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                    >
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 3,
                          backgroundColor: part.color,
                        }}
                      />
                      <Type style={{ fontSize: 14 }}>
                        {part.label}{' '}
                        <Type style={{ fontFamily: f.bold, fontSize: 14 }}>
                          {formatUnits(part.value)} u
                        </Type>
                        {data.insulin!.total > 0 ? (
                          <Type kind="caption">
                            {' '}
                            {Math.round((part.value / data.insulin!.total) * 100)}%
                          </Type>
                        ) : null}
                      </Type>
                    </View>
                  ))}
                </View>
              </Card>
            )}
            {foodsCard}
          </View>
        </View>

        <Card tone="tonal" style={s.report}>
          <View style={{ flex: 1, minWidth: 220, gap: 3 }}>
            <Type kind="heading">Taking this to an appointment?</Type>
            <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>
              A one-page summary of this period you can print or save as a PDF.
            </Type>
          </View>
          <Button
            label="Open the report"
            icon={FileText}
            onPress={() => router.navigate({ pathname: '/report', params: { days: range } })}
          />
        </Card>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 150, gap: 6 },
  tileValue: { fontFamily: f.display, fontSize: 40, lineHeight: 42, letterSpacing: -0.6 },
  tileUnit: { fontFamily: f.medium, fontSize: 13, color: c.muted },
  heroValue: {
    fontFamily: f.display,
    fontSize: 104,
    lineHeight: 100,
    letterSpacing: -3,
    color: c.inRangeGlow,
  },
  heroPercent: { fontFamily: f.display, fontSize: 44, lineHeight: 52, color: c.inRangeGlow },
  cardHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  cardValue: { fontFamily: f.display, fontSize: 44, lineHeight: 46, letterSpacing: -0.8 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.surfaceAlt },
  pattern: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  patternIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  impact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: radius.sm,
  },
  delta: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  split: { flexDirection: 'row', height: 14, gap: 2 },
  report: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
});
