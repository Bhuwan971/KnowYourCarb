import React, { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { NotebookText, Plus, Search, X } from 'lucide-react-native';
import { useApp } from '../../state/AppProvider';
import { useNow } from '../../hooks/useNow';
import { localDay, totalCarbs, tracksGlucose } from '../../lib/model';
import { contextLabels, formatGlucose, unitLabel } from '../../lib/glucose';
import { formatUnits } from '../../lib/insulin';
import { timeline, TimelineEvent } from '../../lib/insights';
import { colors as c, fonts as f, radius, noOutline } from '../../lib/theme';
import { Button, Card, IconButton, Segmented, Type } from '../../components/ui';
import { AddSheet, PageHeading } from '../../components/Shell';
import { Timeline } from '../../components/Timeline';

type Filter = 'all' | 'meal' | 'glucose' | 'insulin';
const PAGE = 10;

const dayTitle = (day: Date, today: string, yesterday: string) => {
  const key = localDay(day);
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  return day.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
};

const matches = (event: TimelineEvent, query: string) => {
  const text =
    event.kind === 'meal'
      ? [
          event.meal.title,
          event.meal.mealType,
          event.meal.note,
          ...event.meal.items.map((item) => item.name),
        ]
      : event.kind === 'glucose'
        ? [
            'glucose',
            event.reading.note,
            event.reading.context ? contextLabels[event.reading.context] : '',
          ]
        : ['insulin', event.dose.kind, event.dose.note];
  return text.join(' ').toLowerCase().includes(query);
};

export default function JournalScreen() {
  const now = useNow(60_000);
  const { meals, readings, doses, settings } = useApp();
  const tracking = tracksGlucose(settings);
  const d = settings.diabetes;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [focused, setFocused] = useState(false);

  const all = useMemo(
    () => timeline(meals, tracking ? readings : [], tracking ? doses : []),
    [meals, readings, doses, tracking],
  );
  const days = useMemo(() => {
    const q = query.trim().toLowerCase();
    const groups = new Map<string, { date: Date; events: TimelineEvent[] }>();
    for (const event of all) {
      if (filter !== 'all' && event.kind !== filter) continue;
      if (q && !matches(event, q)) continue;
      const date = new Date(event.at);
      const key = localDay(date);
      const group = groups.get(key) ?? { date, events: [] };
      group.events.push(event);
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [all, filter, query]);

  const today = localDay(new Date(now));
  const dayBefore = new Date(now);
  dayBefore.setDate(dayBefore.getDate() - 1);
  const yesterday = localDay(dayBefore);
  const summary = (events: TimelineEvent[]) => {
    const carbs = events.reduce(
      (sum, e) => sum + (e.kind === 'meal' ? totalCarbs(e.meal.items) : 0),
      0,
    );
    const glucose = events.flatMap((e) => (e.kind === 'glucose' ? [e.reading.mgdl] : []));
    const units = events.reduce((sum, e) => sum + (e.kind === 'insulin' ? e.dose.units : 0), 0);
    return [
      events.some((e) => e.kind === 'meal') ? `${Math.round(carbs)} g` : null,
      glucose.length
        ? `avg ${formatGlucose(glucose.reduce((a, b) => a + b, 0) / glucose.length, d.unit)} ${unitLabel(d.unit)}`
        : null,
      units ? `${formatUnits(Math.round(units * 10) / 10)} u` : null,
    ]
      .filter(Boolean)
      .join('  ·  ');
  };

  return (
    <>
      <PageHeading
        eyebrow={`${all.length} ${all.length === 1 ? 'entry' : 'entries'}`}
        title="Journal"
        action={
          <Button
            label="Log"
            icon={Plus}
            variant="lime"
            size="sm"
            onPress={() => setAdding(true)}
          />
        }
      />
      <View style={{ maxWidth: 760, gap: 16 }}>
        <View style={[s.search, focused && { borderColor: c.pine }]}>
          <Search size={17} color={c.muted} strokeWidth={2} />
          <TextInput
            accessibilityLabel="Search the journal"
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setShown(PAGE);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Search meals, foods and notes"
            placeholderTextColor={c.faint}
            style={s.searchInput}
          />
          {query ? (
            <IconButton
              label="Clear search"
              icon={X}
              variant="plain"
              size={36}
              onPress={() => setQuery('')}
            />
          ) : null}
        </View>
        {tracking && (
          <Segmented
            label="Show"
            stretch
            value={filter}
            onChange={(next) => {
              setFilter(next);
              setShown(PAGE);
            }}
            options={[
              { key: 'all', label: 'Everything' },
              { key: 'meal', label: 'Meals' },
              { key: 'glucose', label: 'Glucose' },
              { key: 'insulin', label: 'Insulin' },
            ]}
          />
        )}

        {!days.length && (
          <Card padding={28} style={{ alignItems: 'center', gap: 10 }}>
            <NotebookText size={26} color={c.moss} strokeWidth={1.6} />
            <Type kind="heading" style={{ textAlign: 'center' }}>
              {all.length ? 'Nothing matches' : 'Your journal is empty'}
            </Type>
            <Type kind="small" style={{ textAlign: 'center', maxWidth: 340 }}>
              {all.length
                ? 'Try a different word or switch the filter back to everything.'
                : tracking
                  ? 'Meals, glucose readings and insulin doses collect here, day by day.'
                  : 'Meals you log collect here, day by day.'}
            </Type>
            {!all.length && (
              <Button
                label="Log your first entry"
                icon={Plus}
                onPress={() => setAdding(true)}
                style={{ marginTop: 6 }}
              />
            )}
          </Card>
        )}

        {days.slice(0, shown).map(({ date, events }) => (
          <View key={localDay(date)} style={{ gap: 8 }}>
            <View style={s.dayHead}>
              <Type
                kind="heading"
                accessibilityRole="header"
                aria-level={2}
                style={{ fontSize: 22 }}
              >
                {dayTitle(date, today, yesterday)}
              </Type>
              <Type style={s.daySummary}>{summary(events)}</Type>
            </View>
            <Card padding={6}>
              <Timeline events={events} unit={d.unit} targets={d} />
            </Card>
          </View>
        ))}
        {days.length > shown && (
          <Button
            label={`Show earlier days (${days.length - shown} more)`}
            variant="outline"
            onPress={() => setShown(shown + PAGE)}
            style={{ alignSelf: 'center' }}
          />
        )}
      </View>
      <AddSheet open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

const s = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 50,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontFamily: f.medium,
    fontSize: 15,
    color: c.ink,
    ...noOutline,
  },
  dayHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 4,
    marginTop: 8,
  },
  daySummary: { fontFamily: f.mono, fontSize: 11, lineHeight: 16, color: c.muted },
});
