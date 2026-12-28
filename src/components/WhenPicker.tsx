import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { colors as c, fonts as f, radius } from '../lib/theme';
import { Choice, Field, Type } from './ui';
import { useNow } from '../hooks/useNow';

// "A few minutes ago" stays relative until the moment of saving; a picked time is absolute.
// `invalid` means the typed time can't be used; `at` then still holds the last good one.
export type When = { mode: 'ago'; minutes: number } | { mode: 'at'; at: number; invalid?: true };
export const whenReady = (when: When) => when.mode !== 'at' || !when.invalid;
export const resolveWhen = (when: When, now = Date.now()) =>
  when.mode === 'ago' ? now - when.minutes * 60_000 : when.at;

const pad = (n: number) => String(n).padStart(2, '0');
const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const timeText = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
// Local wall-clock time from "2026-03-04" and "07:45"; null when either part is not a real moment.
export function parseLocal(date: string, time: string): number | null {
  const d = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  const value = new Date(year, month - 1, day, hour, minute);
  const real =
    value.getFullYear() === year &&
    value.getMonth() === month - 1 &&
    value.getDate() === day &&
    hour < 24 &&
    minute < 60;
  return real ? value.getTime() : null;
}

const presets = [
  { minutes: 0, label: 'Now' },
  { minutes: 15, label: '15 min ago' },
  { minutes: 30, label: '30 min ago' },
  { minutes: 60, label: '1 h ago' },
  { minutes: 120, label: '2 h ago' },
];

export function WhenPicker({
  value,
  onChange,
  label = 'When',
}: {
  value: When;
  onChange: (when: When) => void;
  label?: string;
}) {
  const [date, setDate] = useState(() => dateText(resolveWhen(value)));
  const [time, setTime] = useState(() => timeText(resolveWhen(value)));
  const custom = value.mode === 'at';
  const now = useNow();
  const edit = (nextDate: string, nextTime: string) => {
    setDate(nextDate);
    setTime(nextTime);
    const at = parseLocal(nextDate, nextTime);
    // An entry can't be logged ahead of time. An unusable value is flagged so the screen can
    // hold Save back, instead of quietly saving the last time that did parse.
    onChange(
      at !== null && at <= Date.now() + 60_000
        ? { mode: 'at', at }
        : { mode: 'at', at: resolveWhen(value), invalid: true },
    );
  };
  const typed = parseLocal(date, time);
  const problem = !custom
    ? null
    : typed === null
      ? 'Use a date like 2026-03-04 and a 24-hour time like 07:45.'
      : typed > now + 60_000
        ? 'That time hasn’t happened yet.'
        : null;
  return (
    <View style={{ gap: 10 }}>
      <Type kind="eyebrow">{label}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {presets.map((preset) => (
          <Choice
            key={preset.minutes}
            label={preset.label}
            selected={value.mode === 'ago' && value.minutes === preset.minutes}
            onPress={() => onChange({ mode: 'ago', minutes: preset.minutes })}
          />
        ))}
        <Choice
          label="Another time"
          selected={custom}
          onPress={() => {
            const at = resolveWhen(value);
            setDate(dateText(at));
            setTime(timeText(at));
            onChange({ mode: 'at', at });
          }}
        />
      </View>
      {custom &&
        (Platform.OS === 'web' ? (
          // The browser's own date-and-time control is better than anything typed.
          React.createElement('input', {
            type: 'datetime-local',
            'aria-label': 'Date and time',
            value: `${date}T${time}`,
            max: `${dateText(now)}T${timeText(now)}`,
            onChange: (e: { target: { value: string } }) => {
              const [nextDate = '', nextTime = ''] = e.target.value.split('T');
              edit(nextDate, nextTime.slice(0, 5));
            },
            style: {
              height: 52,
              padding: '0 14px',
              borderRadius: radius.md,
              border: 'none',
              background: c.wash,
              color: c.ink,
              fontFamily: f.medium,
              fontSize: 15,
              maxWidth: 280,
              boxSizing: 'border-box',
            },
          })
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field
              inline
              label="Date"
              value={date}
              onChangeText={(text) => edit(text, time)}
              placeholder="2026-03-04"
              autoCapitalize="none"
            />
            <Field
              inline
              label="Time (24 h)"
              value={time}
              onChangeText={(text) => edit(date, text)}
              placeholder="07:45"
              keyboardType="numbers-and-punctuation"
            />
          </View>
        ))}
      {problem && (
        <Type accessibilityRole="alert" kind="caption" style={{ color: c.low }}>
          {problem}
        </Type>
      )}
    </View>
  );
}
