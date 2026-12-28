import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, TextInput, View } from 'react-native';
import {
  Calculator,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Save,
  Trash2,
  Upload,
  Vibrate,
} from 'lucide-react-native';
import { useApp } from '../../state/AppProvider';
import { analysisUrl } from '../../lib/analysis';
import {
  DiabetesMode,
  localDay,
  normalizeSettings,
  Settings,
  tracksGlucose,
} from '../../lib/model';
import {
  GlucoseUnit,
  LIMIT_SLACK,
  settingText,
  settingValue,
  toUnit,
  unitLabel,
} from '../../lib/glucose';
import { increments, MealSlot, validDoseSettings } from '../../lib/insulin';
import { demoData, isDemoId } from '../../lib/demo';
import { backupJson, entriesCsv, parseBackup } from '../../lib/exporting';
import { pickTextFile, saveTextFile } from '../../lib/files';
import { colors as c, fonts as f, radius } from '../../lib/theme';
import { PageHeading } from '../../components/Shell';
import { Button, Card, Chip, Choice, Divider, Field, Segmented, Type } from '../../components/ui';

const modes: { key: DiabetesMode; label: string }[] = [
  { key: 'type1', label: 'Type 1' },
  { key: 'type2', label: 'Type 2' },
  { key: 'other', label: 'Watching glucose' },
  { key: 'none', label: 'Just carbs' },
];
const slots: MealSlot[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const number = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : NaN);
const text = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(value);

function Head({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}) {
  return (
    <View style={s.head}>
      <View style={{ flex: 1, gap: 3 }}>
        <Type kind="heading" accessibilityRole="header" aria-level={2}>
          {title}
        </Type>
        {subtitle ? <Type kind="small">{subtitle}</Type> : null}
      </View>
      {trailing}
    </View>
  );
}

function Toggle({
  icon: Icon,
  title,
  body,
  value,
  onChange,
  label,
}: {
  icon: typeof Vibrate;
  title: string;
  body?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <View style={s.row}>
      <View style={s.rowIcon}>
        <Icon size={16} color={c.pine} strokeWidth={2} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Type style={{ fontFamily: f.bold, fontSize: 14 }}>{title}</Type>
        {body ? <Type kind="caption">{body}</Type> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: c.sageDeep, true: c.pine }}
        thumbColor={c.white}
        // react-native-web colours the switched-on thumb separately.
        {...({ activeThumbColor: c.lime } as object)}
      />
    </View>
  );
}

function formFrom(settings: Settings) {
  const d = settings.diabetes;
  return {
    name: settings.name,
    goal: text(settings.goal),
    haptics: settings.haptics,
    mode: d.mode,
    unit: d.unit,
    low: settingText(d.targetLow, d.unit),
    high: settingText(d.targetHigh, d.unit),
    carbBasis: d.carbBasis,
    enabled: d.dose.enabled,
    icr: text(d.dose.icr),
    isf: settingText(d.dose.isf, d.unit, true),
    target: settingText(d.dose.target, d.unit),
    dia: text(d.dose.diaHours),
    increment: d.dose.increment,
    maxBolus: text(d.dose.maxBolus),
    byMeal: Object.fromEntries(slots.map((slot) => [slot, text(d.dose.icrByMeal[slot])])) as Record<
      MealSlot,
      string
    >,
  };
}
type Form = ReturnType<typeof formFrom>;

// Turns the form into settings, or explains the first thing that is wrong with it.
function settingsFrom(form: Form, current: Settings): Settings | string {
  const goal = form.goal.trim() ? number(form.goal) : null;
  if (goal !== null && (!Number.isFinite(goal) || goal <= 0 || goal > 2000))
    return 'Enter a daily carb reference between 1 and 2,000 g, or leave it blank.';
  const show = (mgdl: number) => `${toUnit(mgdl, form.unit)}`;
  const u = unitLabel(form.unit);
  // Untouched fields keep their stored values exactly; only edited ones are read from the text.
  const was = current.diabetes;
  const targetLow = settingValue(form.low, form.unit, was.targetLow);
  const targetHigh = settingValue(form.high, form.unit, was.targetHigh);
  if (!(targetLow >= 60 - LIMIT_SLACK && targetLow <= 100 + LIMIT_SLACK))
    return `The bottom of your range should be between ${show(60)} and ${show(100)} ${u}.`;
  if (!(targetHigh >= 120 - LIMIT_SLACK && targetHigh <= 250 + LIMIT_SLACK))
    return `The top of your range should be between ${show(120)} and ${show(250)} ${u}.`;
  const optional = (value: string) => (value.trim() ? number(value) : null);
  const icrByMeal: Partial<Record<MealSlot, number>> = {};
  for (const slot of slots) {
    const value = optional(form.byMeal[slot]);
    if (value !== null) icrByMeal[slot] = value;
  }
  const dose = {
    enabled: form.enabled,
    icr: optional(form.icr),
    isf: form.isf.trim() ? settingValue(form.isf, form.unit, was.dose.isf, true) : null,
    target: settingValue(form.target, form.unit, was.dose.target),
    diaHours: number(form.dia),
    increment: form.increment,
    maxBolus: number(form.maxBolus),
    icrByMeal,
  };
  const problem = validDoseSettings(dose);
  if (problem) return problem;
  const next: Settings = {
    ...current,
    name: form.name.trim(),
    goal,
    haptics: form.haptics,
    diabetes: {
      mode: form.mode,
      unit: form.unit,
      targetLow,
      targetHigh,
      carbBasis: form.carbBasis,
      // The helper is a Type 1 and insulin-user tool; it can't stay on with tracking off.
      dose: { ...dose, enabled: dose.enabled && form.mode !== 'none' },
    },
  };
  return normalizeSettings(next)
    ? next
    : 'Some of these values are out of range. Check them and try again.';
}

export default function SettingsScreen() {
  const app = useApp();
  const { settings, meals, readings, doses, updateSettings, notify } = app;
  const [form, setForm] = useState<Form>(() => formFrom(settings));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [erasing, setErasing] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };
  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(formFrom(settings)),
    [form, settings],
  );
  const tracking = form.mode !== 'none';
  const u = unitLabel(form.unit);
  const hasDemo = useMemo(
    () =>
      meals.some((m) => isDemoId(m.id)) ||
      readings.some((r) => isDemoId(r.id)) ||
      doses.some((dose) => isDemoId(dose.id)),
    [meals, readings, doses],
  );
  const ownCount =
    meals.filter((m) => m.source !== 'sample').length + readings.length + doses.length;

  const switchUnit = (next: GlucoseUnit) => {
    if (next === form.unit) return;
    // Converted from the stored value while a field is untouched, so switching there and back
    // changes nothing.
    const was = settings.diabetes;
    const convert = (value: string, stored: number | null, fine = false) => {
      const mgdl = settingValue(value, form.unit, stored, fine);
      return value.trim() && Number.isFinite(mgdl) ? settingText(mgdl, next, fine) : value;
    };
    setForm((current) => ({
      ...current,
      unit: next,
      low: convert(current.low, was.targetLow),
      high: convert(current.high, was.targetHigh),
      isf: convert(current.isf, was.dose.isf, true),
      target: convert(current.target, was.dose.target),
    }));
  };
  const save = async () => {
    const next = settingsFrom(form, settings);
    if (typeof next === 'string') return setError(next);
    setSaving(true);
    setError(null);
    try {
      await updateSettings(next);
      setForm(formFrom(next));
      notify('Settings saved.');
    } catch {
      setError('Couldn’t save your settings. Please try again.');
    } finally {
      setSaving(false);
    }
  };
  const saveRow = (dirty || error) && (
    <View style={{ gap: 10 }}>
      {error && (
        <Type accessibilityRole="alert" style={{ color: c.low, fontSize: 13, lineHeight: 19 }}>
          {error}
        </Type>
      )}
      <Button
        label="Save settings"
        icon={Save}
        busy={saving}
        disabled={!dirty}
        onPress={() => void save()}
        style={{ alignSelf: 'flex-start' }}
      />
    </View>
  );

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    try {
      await task();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'That didn’t work. Please try again.');
    } finally {
      setBusy(null);
    }
  };
  // The local day, as the report's file name uses: the UTC date is tomorrow's in the evening.
  const today = localDay(new Date());
  const restore = (raw: string) =>
    run('import', async () => {
      const backup = parseBackup(raw);
      // Settings come back only into an empty journal (a reinstall); they never replace ones
      // already in use here.
      const bringSettings = ownCount === 0 && backup.settings !== null;
      const { added } = await app.mergeEntries(backup);
      if (bringSettings && backup.settings) {
        const restored = { ...backup.settings, onboarded: true };
        await updateSettings(restored);
        setForm(formFrom(restored));
      }
      notify(
        added
          ? `Added ${added} ${added === 1 ? 'entry' : 'entries'}${bringSettings ? ' and your settings' : ''}${backup.skipped ? `; ${backup.skipped} couldn’t be read` : ''}.`
          : bringSettings
            ? 'Your settings are back. Everything else in that backup is already here.'
            : 'Everything in that backup is already here.',
      );
      setPasting(false);
      setPasted('');
    });
  const check = async () => {
    if (!analysisUrl) return;
    setChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${analysisUrl}/health`, { signal: controller.signal });
      const result = await response.json();
      const foods = Number(result.foods) || 0;
      setStatus(
        [
          result.configured
            ? 'Photo estimates are connected: snaps and imports scan automatically.'
            : result.describe
              ? 'Typed descriptions and food search work now. Photo estimates need an AI key on the service.'
              : 'The service is running, but photo estimates still need an AI key.',
          foods
            ? `USDA database: ${foods.toLocaleString()} foods ready for matching and search.`
            : 'The USDA database file is missing on the service.',
          result.branded
            ? 'USDA Branded Foods is connected for barcodes.'
            : 'Barcodes use Open Food Facts.',
        ].join(' '),
      );
    } catch {
      setStatus('Couldn’t reach the carb service. Your journal still works.');
    } finally {
      clearTimeout(timer);
      setChecking(false);
    }
  };

  return (
    <>
      <PageHeading title="Settings" />
      <View style={{ maxWidth: 720, gap: 16 }}>
        <Card padding={22} style={{ gap: 18 }}>
          <Head title="You" />
          <Field
            label="What should we call you?"
            placeholder="Your first name (optional)"
            value={form.name}
            onChangeText={(value) => set('name', value)}
            maxLength={35}
          />
          <Field
            label="Daily carb reference (optional)"
            value={form.goal}
            onChangeText={(value) => set('goal', value)}
            placeholder="Leave blank to just keep track"
            keyboardType="decimal-pad"
            suffix="g"
          />
          <Toggle
            icon={Vibrate}
            title="Haptic feedback"
            label="Enable haptics"
            value={form.haptics}
            onChange={(value) => set('haptics', value)}
          />
          {saveRow}
        </Card>

        <Card padding={22} style={{ gap: 18 }}>
          <Head
            title="Glucose"
            subtitle="What Carbsy tracks alongside carbs, and the range that colours every reading."
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {modes.map((mode) => (
              <Choice
                key={mode.key}
                label={mode.label}
                selected={form.mode === mode.key}
                onPress={() => set('mode', mode.key)}
              />
            ))}
          </View>
          {tracking && (
            <>
              <Segmented
                label="Glucose unit"
                stretch
                value={form.unit}
                onChange={switchUnit}
                options={[
                  { key: 'mgdl', label: 'mg/dL' },
                  { key: 'mmol', label: 'mmol/L' },
                ]}
              />
              <View style={s.pair}>
                <Field
                  inline
                  label="In range from"
                  value={form.low}
                  onChangeText={(value) => set('low', value)}
                  keyboardType="decimal-pad"
                  suffix={u}
                />
                <Field
                  inline
                  label="Up to"
                  value={form.high}
                  onChangeText={(value) => set('high', value)}
                  keyboardType="decimal-pad"
                  suffix={u}
                />
              </View>
              <Type kind="caption">
                70–180 mg/dL (3.9–10.0 mmol/L) is the usual range. Use the one your care team gave
                you.
              </Type>
            </>
          )}
          {saveRow}
        </Card>

        {tracking && (
          <Card padding={22} style={{ gap: 18 }}>
            <Head
              title="Dose helper"
              subtitle="Works out a mealtime dose from the carbs in a meal, your latest reading and the insulin still active, using only the numbers you enter here."
              trailing={
                <Chip
                  color={form.enabled ? c.limeSoft : c.surfaceAlt}
                  textColor={form.enabled ? c.limeInk : c.muted}
                >
                  {form.enabled ? 'ON' : 'OFF'}
                </Chip>
              }
            />
            <Toggle
              icon={Calculator}
              title="Show dose suggestions"
              body="Off by default. Turn it on only with ratios from your care team."
              label="Enable the dose helper"
              value={form.enabled}
              onChange={(value) => set('enabled', value)}
            />
            <View style={s.pair}>
              <Field
                inline
                label="Carb ratio"
                value={form.icr}
                onChangeText={(value) => set('icr', value)}
                keyboardType="decimal-pad"
                placeholder="e.g. 10"
                suffix="g per u"
              />
              <Field
                inline
                label="Correction factor"
                value={form.isf}
                onChangeText={(value) => set('isf', value)}
                keyboardType="decimal-pad"
                placeholder={form.unit === 'mmol' ? 'e.g. 2.5' : 'e.g. 45'}
                suffix={`${u} per u`}
              />
            </View>
            <View style={s.pair}>
              <Field
                inline
                label="Correct down to"
                value={form.target}
                onChangeText={(value) => set('target', value)}
                keyboardType="decimal-pad"
                suffix={u}
              />
              <Field
                inline
                label="Insulin acts for"
                value={form.dia}
                onChangeText={(value) => set('dia', value)}
                keyboardType="decimal-pad"
                suffix="hours"
              />
            </View>
            <Type kind="caption" style={{ marginTop: -6 }}>
              Rapid-acting insulin keeps working for five to six hours. A shorter action time counts
              less insulin as still active, which makes suggested corrections larger.
            </Type>
            <View style={{ gap: 8 }}>
              <Type kind="label">Smallest step your pen or pump can give</Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {increments.map((step) => (
                  <Choice
                    key={step}
                    label={`${step} u`}
                    selected={form.increment === step}
                    onPress={() => set('increment', step)}
                  />
                ))}
              </View>
            </View>
            <Field
              label="Largest single dose"
              value={form.maxBolus}
              onChangeText={(value) => set('maxBolus', value)}
              keyboardType="decimal-pad"
              suffix="units"
              hint="Suggestions never go above this, whatever the carb count says."
            />
            <Divider />
            <View style={{ gap: 10 }}>
              <Type kind="label">Different carb ratio by meal (optional)</Type>
              <View style={s.quad}>
                {slots.map((slot) => (
                  <View key={slot} style={{ flexGrow: 1, flexBasis: '45%', minWidth: 130 }}>
                    <Field
                      label={slot}
                      value={form.byMeal[slot]}
                      onChangeText={(value) => set('byMeal', { ...form.byMeal, [slot]: value })}
                      keyboardType="decimal-pad"
                      placeholder={form.icr || '—'}
                      suffix="g/u"
                    />
                  </View>
                ))}
              </View>
            </View>
            <View style={{ gap: 8 }}>
              <Type kind="label">Carbs the helper counts</Type>
              <Segmented
                label="Carbs the helper counts"
                stretch
                value={form.carbBasis}
                onChange={(value) => set('carbBasis', value)}
                options={[
                  { key: 'total', label: 'Total carbs' },
                  { key: 'net', label: 'Minus fiber' },
                ]}
              />
            </View>
            <View style={s.notice}>
              <Type style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}>
                The helper does arithmetic, the way a pump’s bolus calculator does. It can’t see
                exercise, illness, alcohol or a carb estimate that’s off, and it never suggests
                insulin on a reading under {toUnit(70, form.unit)} {u}. You decide every dose.
              </Type>
            </View>
            {saveRow}
          </Card>
        )}

        <Card padding={22} style={{ gap: 16 }}>
          <Head
            title="Your data"
            subtitle={`${ownCount.toLocaleString()} ${ownCount === 1 ? 'entry' : 'entries'} saved on this device. No account, nothing uploaded.`}
          />
          <View style={s.actions}>
            <Button
              label="Back up everything"
              icon={Download}
              variant="secondary"
              busy={busy === 'backup'}
              disabled={!ownCount}
              onPress={() =>
                void run('backup', () =>
                  saveTextFile(
                    `carbsy-backup-${today}.json`,
                    backupJson({ meals, readings, doses }, settings),
                    'application/json',
                  ),
                )
              }
            />
            <Button
              label="Export a spreadsheet"
              icon={FileSpreadsheet}
              variant="secondary"
              busy={busy === 'csv'}
              disabled={!ownCount}
              onPress={() =>
                void run('csv', () =>
                  saveTextFile(
                    `carbsy-entries-${today}.csv`,
                    entriesCsv({ meals, readings, doses }, settings.diabetes.unit),
                    'text/csv',
                  ),
                )
              }
            />
            <Button
              label="Restore a backup"
              icon={Upload}
              variant="outline"
              busy={busy === 'import'}
              onPress={() => {
                if (Platform.OS !== 'web') return setPasting(!pasting);
                pickTextFile('application/json,.json').then(
                  (raw) => {
                    if (raw !== null) void restore(raw);
                  },
                  (error: Error) => notify(error.message),
                );
              }}
            />
          </View>
          {pasting && (
            <View style={{ gap: 10 }}>
              <TextInput
                accessibilityLabel="Paste a backup"
                value={pasted}
                onChangeText={setPasted}
                placeholder="Paste the contents of a Carbsy backup file"
                placeholderTextColor={c.faint}
                multiline
                style={s.paste}
              />
              <Button
                label="Restore from this text"
                size="sm"
                disabled={!pasted.trim()}
                onPress={() => void restore(pasted)}
                style={{ alignSelf: 'flex-start' }}
              />
            </View>
          )}
          <Type kind="caption">
            Backups hold meals, readings, doses and settings, without photos. Restoring adds what’s
            missing and never overwrites an entry; settings come back only into an empty journal.
            Clearing app or browser data removes the journal, so keep a backup.
          </Type>
          <Divider />
          <View style={s.actions}>
            {hasDemo ? (
              <Button
                label="Remove sample data"
                icon={FlaskConical}
                variant="outline"
                busy={busy === 'demo'}
                onPress={() =>
                  void run('demo', async () => {
                    await app.removeDemo();
                    notify('Sample data removed. Your own entries are untouched.');
                  })
                }
              />
            ) : (
              <Button
                label="Load two weeks of sample data"
                icon={FlaskConical}
                variant="outline"
                busy={busy === 'demo'}
                onPress={() =>
                  void run('demo', async () => {
                    const sample = demoData();
                    await app.mergeEntries(
                      tracksGlucose(settings) ? sample : { meals: sample.meals },
                    );
                    notify('Sample data loaded.');
                  })
                }
              />
            )}
            <Button
              label={erasing ? 'Tap again to erase everything' : 'Erase all entries'}
              icon={Trash2}
              variant="danger"
              busy={busy === 'erase'}
              disabled={!meals.length && !readings.length && !doses.length}
              onPress={() => {
                if (!erasing) {
                  setErasing(true);
                  setTimeout(() => setErasing(false), 4000);
                  return;
                }
                setErasing(false);
                void run('erase', async () => {
                  await app.eraseAll();
                  notify('All entries erased. Settings were kept.');
                });
              }}
            />
          </View>
        </Card>

        <Card padding={22} style={{ gap: 16 }}>
          <Head
            title="Carb estimates"
            trailing={
              <Chip
                color={analysisUrl ? c.limeSoft : c.surfaceAlt}
                textColor={analysisUrl ? c.limeInk : c.muted}
              >
                {analysisUrl ? 'CONNECTED' : 'LOCAL MODE'}
              </Chip>
            }
          />
          <Type kind="small" style={{ fontSize: 14, lineHeight: 21 }}>
            {analysisUrl
              ? 'Photos and descriptions go to your Carbsy service, which names the foods and portions and takes every nutrition figure from USDA data. Review estimates before saving.'
              : 'The carb service isn’t connected. You can still enter nutrition from a label.'}
          </Type>
          {analysisUrl && (
            <Button
              label="Check the service"
              variant="secondary"
              busy={checking}
              onPress={() => void check()}
              style={{ alignSelf: 'flex-start' }}
            />
          )}
          {status && (
            <View style={s.notice}>
              <Type accessibilityRole="alert" kind="small" style={{ color: c.inkSoft }}>
                {status}
              </Type>
            </View>
          )}
        </Card>

        <Type kind="caption" style={{ paddingHorizontal: 4, maxWidth: 620 }}>
          Carbsy is a journal and a calculator, not a medical device. Carb counts are estimates, and
          nothing here replaces advice from your care team. In an emergency, call your local
          emergency number.
        </Type>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: c.surfaceAlt,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: c.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pair: { flexDirection: 'row', gap: 12 },
  quad: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  notice: { padding: 14, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  paste: {
    minHeight: 110,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: c.wash,
    fontFamily: f.monoRegular,
    fontSize: 12,
    color: c.ink,
    textAlignVertical: 'top',
  },
});
