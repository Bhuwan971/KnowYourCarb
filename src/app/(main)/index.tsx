import React, { useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Redirect, router } from 'expo-router';
import {
  ArrowDown,
  ArrowDownRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Camera,
  CircleAlert,
  CircleCheck,
  Droplet,
  Info,
  LucideIcon,
  MessageSquareText,
  Plus,
  Search,
  Syringe,
  TriangleAlert,
} from 'lucide-react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useApp } from '../../state/AppProvider';
import { dailyTotal, localDay, newMeal, totalCarbs, tracksGlucose } from '../../lib/model';
import {
  formatGlucose,
  glucoseStats,
  latestReading,
  timeAgo,
  Trend,
  trendOf,
  unitLabel,
  withinDays,
  zoneLabels,
  zoneOf,
} from '../../lib/glucose';
import { formatUnits, insulinOnBoard } from '../../lib/insulin';
import { Nudge, nudges, timeline } from '../../lib/insights';
import { colors as c, fonts as f, radius, zoneColors } from '../../lib/theme';
import { analysisUrl } from '../../lib/analysis';
import { Button, Card, Type } from '../../components/ui';
import { PressableScale } from '../../components/PressableScale';
import { AddSheet } from '../../components/Shell';
import { ChartLegend, DayChart } from '../../components/charts/DayChart';
import { ZoneBar } from '../../components/charts/TrendCharts';
import { Timeline } from '../../components/Timeline';
import { useNow } from '../../hooks/useNow';

const trendIcon: Record<Trend, { icon: LucideIcon; label: string }> = {
  'rising-fast': { icon: ArrowUp, label: 'Rising fast' },
  rising: { icon: ArrowUpRight, label: 'Rising' },
  steady: { icon: ArrowRight, label: 'Steady' },
  falling: { icon: ArrowDownRight, label: 'Falling' },
  'falling-fast': { icon: ArrowDown, label: 'Falling fast' },
};

function HeroStat({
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
    <View style={s.heroStat}>
      <Type
        kind="eyebrow"
        numberOfLines={1}
        style={{ color: c.pineMuted, letterSpacing: 0.4, fontSize: 10 }}
      >
        {label}
      </Type>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Type style={s.heroStatValue}>{value}</Type>
        {unit ? <Type style={s.heroStatUnit}>{unit}</Type> : null}
      </View>
      {note ? (
        <Type numberOfLines={1} style={s.heroStatNote}>
          {note}
        </Type>
      ) : null}
    </View>
  );
}

function WeekFigure({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Type kind="caption">{label}</Type>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Type style={s.weekValue}>{value}</Type>
        {unit ? <Type kind="caption">{unit}</Type> : null}
      </View>
    </View>
  );
}

const nudgeTone: Record<Nudge['tone'], { bg: string; ink: string; icon: LucideIcon }> = {
  danger: { bg: c.lowTint, ink: c.low, icon: TriangleAlert },
  warn: { bg: c.highTint, ink: c.high, icon: CircleAlert },
  info: { bg: c.surface, ink: c.moss, icon: Info },
  good: { bg: c.inRangeTint, ink: c.inRange, icon: CircleCheck },
};

function NudgeCard({ nudge, onAction }: { nudge: Nudge; onAction: () => void }) {
  const tone = nudgeTone[nudge.tone];
  const Icon = tone.icon;
  return (
    <View
      accessibilityRole={nudge.tone === 'danger' ? 'alert' : undefined}
      style={[s.nudge, { backgroundColor: tone.bg }]}
    >
      <Icon size={20} color={tone.ink} strokeWidth={2} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Type kind="subheading" style={{ color: nudge.tone === 'info' ? c.ink : tone.ink }}>
          {nudge.title}
        </Type>
        <Type style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}>{nudge.body}</Type>
        {nudge.action && (
          <Button
            label={nudge.action.label}
            size="sm"
            variant={nudge.tone === 'danger' ? 'primary' : 'outline'}
            onPress={onAction}
            style={{ alignSelf: 'flex-start', marginTop: 6 }}
          />
        )}
      </View>
    </View>
  );
}

export default function TodayScreen() {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const { meals, readings, doses, settings, setDraft, tap } = useApp();
  const now = useNow();
  const [adding, setAdding] = useState(false);
  const tracking = tracksGlucose(settings);
  const d = settings.diabetes;
  const day = useMemo(() => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    // Calendar steps, not fixed hours: a day is 23 or 25 hours long when the clocks change.
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const week = new Date(start);
    week.setDate(week.getDate() - 6);
    return { from: start.getTime(), to: end.getTime(), weekFrom: week.getTime(), date: start };
  }, [now]);
  const events = useMemo(
    () => timeline(meals, tracking ? readings : [], tracking ? doses : [], day.date),
    [meals, readings, doses, tracking, day.date],
  );
  if (!settings.onboarded) return <Redirect href="/onboarding" />;

  const carbs = dailyTotal(meals, new Date(now));
  const mealCount = events.filter((e) => e.kind === 'meal').length;
  const last = latestReading(readings, now);
  const zone = last ? zoneOf(last.mgdl, d) : null;
  const ageMinutes = last ? (now - Date.parse(last.at)) / 60_000 : Infinity;
  const stale = ageMinutes > 180;
  const trend = trendOf(readings, now);
  const TrendIcon = trend ? trendIcon[trend].icon : null;
  const iob = insulinOnBoard(doses, d.dose.diaHours, now);
  const todayReadings = readings.filter((r) => {
    const t = Date.parse(r.at);
    return t >= day.from && t <= now;
  });
  const todayStats = glucoseStats(todayReadings, d);
  const week = glucoseStats(withinDays(readings, 7, new Date(now)), d);
  // The last seven calendar days of the person's own meals, as Trends counts them.
  const weekMeals = meals.filter((meal) => {
    const t = Date.parse(meal.createdAt);
    return meal.source !== 'sample' && t >= day.weekFrom && t <= now;
  });
  const weekDays = new Set(weekMeals.map((meal) => localDay(meal.createdAt))).size;
  const weekCarbs = weekDays
    ? Math.round(weekMeals.reduce((sum, meal) => sum + totalCarbs(meal.items), 0) / weekDays)
    : null;
  const attention = nudges({ now, meals, readings, settings });
  const hour = new Date(now).getHours();
  const greeting =
    hour < 5
      ? 'Still up'
      : hour < 12
        ? 'Good morning'
        : hour < 17
          ? 'Good afternoon'
          : 'Good evening';
  const act = (target: NonNullable<Nudge['action']>['target']) => {
    tap();
    if (target === 'glucose') router.navigate('/glucose');
    else if (target === 'insulin') router.navigate('/insulin');
    else if (target === 'trends') router.navigate('/trends');
    else setAdding(true);
  };
  const manual = () => {
    tap();
    setDraft(newMeal());
    router.navigate('/review');
  };

  const hero = tracking ? (
    <View style={s.hero}>
      <View style={s.heroTop}>
        <Type kind="eyebrow" style={{ color: c.pineMuted }}>
          {last ? `Glucose · ${timeAgo(last.at, now)}` : 'Glucose'}
        </Type>
        {last && zone && (
          <View style={s.zonePill}>
            <View style={[s.zoneDot, { backgroundColor: zoneColors[zone].glow }]} />
            <Type style={[s.zoneText, { color: zoneColors[zone].glow }]}>
              {stale ? 'Last reading' : zoneLabels[zone]}
            </Type>
          </View>
        )}
      </View>
      {last && zone ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Latest glucose ${formatGlucose(last.mgdl, d.unit)} ${unitLabel(d.unit)}, ${zoneLabels[zone]}, ${timeAgo(last.at, now)}. Log a new reading`}
          onPress={() => act('glucose')}
          style={s.readout}
        >
          <Type
            style={[s.reading, { color: zoneColors[zone].glow }, stale && { color: c.pineMuted }]}
          >
            {formatGlucose(last.mgdl, d.unit)}
          </Type>
          <View style={{ gap: 4, paddingBottom: 14 }}>
            {TrendIcon && trend && !stale && (
              <View
                accessibilityLabel={trendIcon[trend].label}
                style={[s.trend, { backgroundColor: 'rgba(255,252,246,0.1)' }]}
              >
                <TrendIcon size={18} color={c.surface} strokeWidth={2.2} />
              </View>
            )}
            <Type style={s.readingUnit}>{unitLabel(d.unit)}</Type>
          </View>
        </PressableScale>
      ) : (
        <View style={{ gap: 12, paddingVertical: 10 }}>
          <Type style={[s.reading, { color: c.pineMuted, fontSize: 64, lineHeight: 68 }]}>
            No readings yet
          </Type>
          <Button
            label="Log your first reading"
            icon={Droplet}
            variant="lime"
            onPress={() => act('glucose')}
            style={{ alignSelf: 'flex-start' }}
          />
        </View>
      )}
      <DayChart
        dark
        readings={readings}
        meals={meals}
        doses={doses}
        from={day.from}
        to={day.to}
        now={now}
        targets={d}
        unit={d.unit}
        height={wide ? 190 : 164}
        emptyText="Today’s readings will draw here"
      />
      <View style={{ marginTop: 6 }}>
        <ChartLegend dark />
      </View>
      <View style={s.heroStats}>
        <HeroStat
          label="Carbs"
          value={String(carbs)}
          unit={settings.goal ? `/ ${settings.goal} g` : 'g'}
          note={`${mealCount} ${mealCount === 1 ? 'meal' : 'meals'} today`}
        />
        <View style={s.heroRule} />
        <HeroStat
          label="Insulin"
          value={iob > 0.04 ? formatUnits(Math.round(iob * 10) / 10) : '0'}
          unit="u"
          note="still active"
        />
        <View style={s.heroRule} />
        <HeroStat
          label="In range"
          value={todayStats.count ? `${Math.round(todayStats.share.inRange)}` : '—'}
          unit={todayStats.count ? '%' : undefined}
          note={`of ${todayStats.count} ${todayStats.count === 1 ? 'check' : 'checks'}`}
        />
      </View>
    </View>
  ) : (
    <View style={s.hero}>
      <Type kind="eyebrow" style={{ color: c.pineMuted }}>
        Carbs today
      </Type>
      <View style={s.readout}>
        <Type style={[s.reading, { color: c.lime }]}>{carbs}</Type>
        <Type style={[s.readingUnit, { paddingBottom: 16 }]}>
          {settings.goal ? `of ${settings.goal} g` : 'grams'}
        </Type>
      </View>
      {settings.goal ? (
        <View style={s.goalTrack}>
          <View
            style={[s.goalFill, { width: `${Math.min(100, (carbs / settings.goal) * 100)}%` }]}
          />
        </View>
      ) : null}
      <View style={[s.heroStats, { marginTop: 18 }]}>
        <HeroStat label="Meals logged" value={String(mealCount)} />
        <View style={s.heroRule} />
        <HeroStat
          label="Per meal"
          value={mealCount ? String(Math.round(carbs / mealCount)) : '—'}
          unit={mealCount ? 'g avg' : undefined}
        />
      </View>
    </View>
  );

  const quick: { label: string; icon: LucideIcon; onPress: () => void; primary?: boolean }[] =
    tracking
      ? [
          { label: 'Meal', icon: Camera, onPress: () => act('meal'), primary: true },
          { label: 'Glucose', icon: Droplet, onPress: () => act('glucose') },
          { label: 'Insulin', icon: Syringe, onPress: () => act('insulin') },
        ]
      : [
          {
            label: 'Snap',
            icon: Camera,
            onPress: () => {
              tap();
              router.navigate('/capture');
            },
            primary: true,
          },
          ...(analysisUrl
            ? [
                {
                  label: 'Describe',
                  icon: MessageSquareText,
                  onPress: () => {
                    tap();
                    router.navigate('/describe');
                  },
                },
              ]
            : []),
          { label: 'Search', icon: Search, onPress: manual },
        ];

  const actions = (
    <View style={s.quickRow}>
      {quick.map(({ label, icon: Icon, onPress, primary }) => (
        <PressableScale
          key={label}
          accessibilityRole="button"
          accessibilityLabel={`Log ${label.toLowerCase()}`}
          onPress={onPress}
          style={[s.quick, primary && { backgroundColor: c.lime }]}
          hoverStyle={{ opacity: 0.9 }}
        >
          <Icon size={22} color={primary ? c.limeInk : c.pine} strokeWidth={1.9} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Plus size={12} color={primary ? c.limeInk : c.muted} strokeWidth={2.6} />
            <Type
              style={{
                fontFamily: f.bold,
                fontSize: 14,
                color: primary ? c.limeInk : c.ink,
              }}
            >
              {label}
            </Type>
          </View>
        </PressableScale>
      ))}
    </View>
  );

  const weekCard =
    tracking && week.count >= 4 ? (
      <PressableScale
        accessibilityRole="link"
        accessibilityLabel={`Last 7 days: ${Math.round(week.share.inRange)} percent of readings in range. Open trends`}
        onPress={() => act('trends')}
        style={s.week}
        hoverStyle={{ backgroundColor: c.white }}
      >
        <View style={s.logHead}>
          <Type kind="eyebrow">Last 7 days</Type>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Type style={{ fontFamily: f.bold, fontSize: 13, color: c.moss }}>Trends</Type>
            <ArrowRight size={14} color={c.moss} strokeWidth={2.2} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <WeekFigure label="In range" value={`${Math.round(week.share.inRange)}`} unit="%" />
          <WeekFigure
            label="Average"
            value={week.mean === null ? '—' : formatGlucose(week.mean, d.unit)}
            unit={unitLabel(d.unit)}
          />
          <WeekFigure
            label="Lows"
            value={String(week.counts.low + week.counts.veryLow)}
            unit={`of ${week.count}`}
          />
          <WeekFigure
            label="Carbs a day"
            value={weekCarbs === null ? '—' : String(weekCarbs)}
            unit={weekCarbs === null ? undefined : 'g'}
          />
        </View>
        <ZoneBar compact stats={week} targets={d} unit={d.unit} />
      </PressableScale>
    ) : null;

  const log = (
    <Card padding={wide ? 22 : 18} style={{ gap: 6 }}>
      <View style={s.logHead}>
        <Type kind="heading" accessibilityRole="header" aria-level={2}>
          Today’s log
        </Type>
        <Type kind="eyebrow">
          {events.length} {events.length === 1 ? 'entry' : 'entries'}
        </Type>
      </View>
      {events.length ? (
        <Timeline events={events} unit={d.unit} targets={d} />
      ) : (
        <View style={s.emptyLog}>
          <Type
            style={{ fontFamily: f.displayItalic, fontSize: 22, lineHeight: 28, color: c.inkSoft }}
          >
            A clean page.
          </Type>
          <Type kind="small" style={{ textAlign: 'center', maxWidth: 300 }}>
            {tracking
              ? 'Log a reading, a meal or a dose and your day builds up here.'
              : 'Snap or describe a meal and your day builds up here.'}
          </Type>
        </View>
      )}
    </Card>
  );

  return (
    <View style={s.page}>
      <Animated.View entering={FadeInDown.duration(320)} style={{ gap: 6 }}>
        <Type kind="eyebrow">
          {new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
        </Type>
        <Type
          accessibilityRole="header"
          kind="title"
          style={wide && { fontSize: 44, lineHeight: 48 }}
        >
          {greeting}
          {settings.name ? `, ${settings.name}` : ''}
        </Type>
      </Animated.View>
      <View style={[s.columns, wide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
        <View style={[s.column, wide && { flex: 1.15 }]}>
          <Animated.View entering={FadeInDown.delay(60).duration(360)}>{hero}</Animated.View>
          <Animated.View entering={FadeInDown.delay(120).duration(360)}>{actions}</Animated.View>
          {attention.map((nudge) => (
            <Animated.View key={nudge.id} entering={FadeInDown.delay(160).duration(360)}>
              <NudgeCard nudge={nudge} onAction={() => nudge.action && act(nudge.action.target)} />
            </Animated.View>
          ))}
          {wide && weekCard}
        </View>
        <Animated.View
          entering={FadeInDown.delay(200).duration(360)}
          style={[s.column, wide && { flex: 1 }]}
        >
          {log}
          {!wide && weekCard}
        </Animated.View>
      </View>
      <AddSheet open={adding} onClose={() => setAdding(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  page: { width: '100%', gap: 20 },
  columns: { gap: 18 },
  column: { gap: 14 },
  hero: {
    backgroundColor: c.pine,
    borderRadius: radius.xl,
    padding: 22,
    paddingBottom: 18,
    overflow: 'hidden',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  zonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: c.washDark,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  zoneDot: { width: 6, height: 6, borderRadius: 3 },
  zoneText: {
    fontFamily: f.mono,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  readout: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 2, marginBottom: 6 },
  reading: {
    fontFamily: f.display,
    fontSize: 104,
    lineHeight: 104,
    letterSpacing: -3,
    fontVariant: ['tabular-nums'],
  },
  readingUnit: { fontFamily: f.mono, fontSize: 12, lineHeight: 16, color: c.pineMuted },
  trend: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroStats: {
    flexDirection: 'row',
    marginTop: 22,
  },
  heroStat: { flex: 1, gap: 6 },
  // Space, not a rule, between the three figures.
  heroRule: { width: 20 },
  heroStatValue: {
    fontFamily: f.display,
    fontSize: 30,
    lineHeight: 32,
    color: c.surface,
    fontVariant: ['tabular-nums'],
  },
  heroStatUnit: { fontFamily: f.monoRegular, fontSize: 11, lineHeight: 14, color: c.pineMuted },
  heroStatNote: { fontSize: 12, lineHeight: 16, color: c.pineMuted },
  week: {
    gap: 14,
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
  },
  weekValue: { fontFamily: f.display, fontSize: 28, lineHeight: 30, color: c.ink },
  goalTrack: { height: 6, borderRadius: 3, backgroundColor: c.pineLine, overflow: 'hidden' },
  goalFill: { height: 6, borderRadius: 3, backgroundColor: c.lime },
  quickRow: { flexDirection: 'row', gap: 10 },
  quick: {
    flex: 1,
    minHeight: 84,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
    padding: 14,
    justifyContent: 'space-between',
  },
  nudge: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
  },
  logHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  emptyLog: { alignItems: 'center', gap: 6, paddingVertical: 34 },
});
