import React, { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LucideIcon,
  Droplet,
  Sprout,
  Utensils,
  Waves,
} from 'lucide-react-native';
import { useApp } from '../state/AppProvider';
import { DiabetesMode } from '../lib/model';
import { fromUnit, GlucoseUnit, LIMIT_SLACK, toUnit, unitLabel } from '../lib/glucose';
import { demoData } from '../lib/demo';
import { colors as c, fonts as f, radius, noOutline } from '../lib/theme';
import { Button, IconButton, Segmented, Type } from '../components/ui';
import { PressableScale } from '../components/PressableScale';
import { Wordmark } from '../components/Shell';

const modes: { key: DiabetesMode; icon: LucideIcon; title: string; body: string }[] = [
  {
    key: 'type1',
    icon: Droplet,
    title: 'Type 1 diabetes',
    body: 'Carbs, glucose, insulin on board and a dose helper that uses your own ratios.',
  },
  {
    key: 'type2',
    icon: Waves,
    title: 'Type 2 diabetes',
    body: 'Carbs and glucose side by side, with insulin logging if you use it.',
  },
  {
    key: 'other',
    icon: Sprout,
    title: 'Watching my glucose',
    body: 'Gestational, LADA, prediabetes, or simply curious what meals do.',
  },
  {
    key: 'none',
    icon: Utensils,
    title: 'Just counting carbs',
    body: 'A carb journal without glucose or insulin. You can turn those on later.',
  },
];

function DarkInput({
  label,
  suffix,
  ...props
}: React.ComponentProps<typeof TextInput> & { label: string; suffix?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flex: 1, gap: 8 }}>
      <Type kind="eyebrow" style={{ color: c.pineMuted }}>
        {label}
      </Type>
      <View style={[s.darkField, focused && { borderColor: c.lime }]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor="rgba(255,252,246,0.35)"
          {...props}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={s.darkInput}
        />
        {suffix ? <Type style={{ color: c.pineMuted, fontSize: 13 }}>{suffix}</Type> : null}
      </View>
    </View>
  );
}

export default function OnboardingScreen() {
  const { settings, updateSettings, mergeEntries, notify, tap } = useApp();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(settings.name);
  const [mode, setMode] = useState<DiabetesMode>(
    settings.onboarded ? settings.diabetes.mode : 'type1',
  );
  const [unit, setUnit] = useState<GlucoseUnit>(settings.diabetes.unit);
  const [low, setLow] = useState(
    String(toUnit(settings.diabetes.targetLow, settings.diabetes.unit)),
  );
  const [high, setHigh] = useState(
    String(toUnit(settings.diabetes.targetHigh, settings.diabetes.unit)),
  );
  const [busy, setBusy] = useState(false);
  const tracking = mode !== 'none';
  const steps = tracking ? 4 : 3;
  const last = step === steps - 1;

  const switchUnit = (next: GlucoseUnit) => {
    if (next === unit) return;
    // Keep the same range, shown in the other unit.
    const convert = (text: string) => {
      const value = Number(text.replace(',', '.'));
      return Number.isFinite(value) ? String(toUnit(fromUnit(value, unit), next)) : text;
    };
    setLow(convert(low));
    setHigh(convert(high));
    setUnit(next);
  };
  const targetLow = fromUnit(Number(low.replace(',', '.')), unit);
  const targetHigh = fromUnit(Number(high.replace(',', '.')), unit);
  const show = (mgdl: number) => toUnit(mgdl, unit);
  const rangeProblem = !tracking
    ? null
    : !Number.isFinite(targetLow) || targetLow < 60 - LIMIT_SLACK || targetLow > 100 + LIMIT_SLACK
      ? `The bottom of your range should be between ${show(60)} and ${show(100)} ${unitLabel(unit)}.`
      : !Number.isFinite(targetHigh) ||
          targetHigh < 120 - LIMIT_SLACK ||
          targetHigh > 250 + LIMIT_SLACK
        ? `The top of your range should be between ${show(120)} and ${show(250)} ${unitLabel(unit)}.`
        : null;

  const finish = async (withSamples: boolean) => {
    setBusy(true);
    try {
      await updateSettings({
        ...settings,
        name: name.trim(),
        onboarded: true,
        diabetes: tracking
          ? { ...settings.diabetes, mode, unit, targetLow, targetHigh }
          : // The dose helper can't stay on with tracking off.
            {
              ...settings.diabetes,
              mode,
              dose: { ...settings.diabetes.dose, enabled: false },
            },
      });
      if (withSamples) {
        const sample = demoData();
        await mergeEntries(tracking ? sample : { meals: sample.meals });
        notify('Sample data loaded. Remove it any time in Settings.');
      }
      router.replace('/');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Couldn’t save your setup.');
      setBusy(false);
    }
  };
  const next = () => {
    tap();
    setStep(step + 1);
  };

  const pages: React.ReactNode[] = [
    <View key="hello" style={s.page}>
      <Type style={s.headline}>
        Know your carbs.{'\n'}
        <Type style={[s.headline, s.italic]}>Stay ahead</Type> of your glucose.
      </Type>
      <Type style={s.lede}>
        Carbsy turns a photo or a sentence into a carb count grounded in USDA data, and keeps your
        meals, glucose and insulin on one page so you can see what happened and what’s still
        working.
      </Type>
      <DarkInput
        label="What should we call you? (optional)"
        value={name}
        onChangeText={setName}
        placeholder="First name"
        maxLength={35}
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={next}
      />
    </View>,
    <View key="mode" style={s.page}>
      <Type style={s.question}>What are you keeping an eye on?</Type>
      <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
        {modes.map(({ key, icon: Icon, title, body }) => {
          const selected = mode === key;
          return (
            <PressableScale
              key={key}
              accessibilityRole="radio"
              accessibilityLabel={title}
              accessibilityState={{ selected }}
              aria-checked={selected}
              onPress={() => {
                tap();
                setMode(key);
              }}
              style={[s.option, selected && s.optionOn]}
            >
              <View style={[s.optionIcon, selected && { backgroundColor: c.lime }]}>
                <Icon size={18} color={selected ? c.limeInk : c.surface} strokeWidth={1.9} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Type style={s.optionTitle}>{title}</Type>
                <Type style={s.optionBody}>{body}</Type>
              </View>
              {selected && <Check size={18} color={c.lime} strokeWidth={2.4} />}
            </PressableScale>
          );
        })}
      </View>
    </View>,
    ...(tracking
      ? [
          <View key="range" style={s.page}>
            <Type style={s.question}>Your units and target range</Type>
            <Type style={s.lede}>
              The range colours every reading and drives time in range. 70–180 mg/dL (3.9–10.0
              mmol/L) is the usual starting point; use the one your care team gave you.
            </Type>
            <Segmented
              dark
              stretch
              label="Glucose unit"
              value={unit}
              onChange={switchUnit}
              options={[
                { key: 'mgdl', label: 'mg/dL' },
                { key: 'mmol', label: 'mmol/L' },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <DarkInput
                label="In range from"
                value={low}
                onChangeText={setLow}
                keyboardType="decimal-pad"
                inputMode="decimal"
                suffix={unitLabel(unit)}
              />
              <DarkInput
                label="Up to"
                value={high}
                onChangeText={setHigh}
                keyboardType="decimal-pad"
                inputMode="decimal"
                suffix={unitLabel(unit)}
              />
            </View>
            {rangeProblem && (
              <Type accessibilityRole="alert" style={{ color: c.highGlow, fontSize: 13 }}>
                {rangeProblem}
              </Type>
            )}
          </View>,
        ]
      : []),
    <View key="start" style={s.page}>
      <Type style={s.question}>{name.trim() ? `You’re set, ${name.trim()}.` : 'You’re set.'}</Type>
      <Type style={s.lede}>
        Everything stays on this device: no account, no cloud.
        {mode === 'type1'
          ? ' The dose helper is off until you add your own carb ratio and correction factor in Settings.'
          : ''}
      </Type>
      <View style={s.fine}>
        <Type style={s.fineText}>
          Carbsy is a journal and a calculator, not a medical device. Carb counts are estimates to
          review, and nothing here replaces your care team’s advice.
        </Type>
      </View>
      <View style={{ gap: 10 }}>
        <Button
          label="Start with a clean page"
          variant="lime"
          size="lg"
          icon={ArrowRight}
          busy={busy}
          onPress={() => void finish(false)}
        />
        <Button
          label="Look around with two weeks of sample data"
          variant="glass"
          disabled={busy}
          onPress={() => void finish(true)}
        />
      </View>
    </View>,
  ];

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.top}>
        {step > 0 ? (
          <IconButton
            label="Back"
            icon={ArrowLeft}
            variant="dark"
            onPress={() => setStep(step - 1)}
          />
        ) : (
          <Wordmark size={28} light />
        )}
        <Type style={s.counter}>
          {String(step + 1).padStart(2, '0')} / {String(steps).padStart(2, '0')}
        </Type>
      </View>
      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View key={step} entering={FadeInDown.duration(320)} style={s.column}>
          {pages[step]}
        </Animated.View>
      </ScrollView>
      {!last && (
        <View style={s.footer}>
          <Button
            label="Continue"
            variant="lime"
            size="lg"
            icon={ArrowRight}
            disabled={step === 2 && !!rangeProblem}
            onPress={next}
            style={{ maxWidth: 520, width: '100%', alignSelf: 'center' }}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.pine },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    minHeight: 68,
  },
  counter: { fontFamily: f.mono, fontSize: 11, letterSpacing: 1.2, color: c.pineMuted },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24, paddingBottom: 32 },
  column: { maxWidth: 520, width: '100%', alignSelf: 'center' },
  page: { gap: 22 },
  headline: {
    fontFamily: f.display,
    fontSize: 50,
    lineHeight: 52,
    letterSpacing: -1.2,
    color: c.surface,
  },
  italic: { fontFamily: f.displayItalic, color: c.lime },
  question: {
    fontFamily: f.display,
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: c.surface,
  },
  lede: { fontSize: 16, lineHeight: 24, color: c.pineMuted },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.lg,
    // Outlined only when chosen.
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255,252,246,0.06)',
  },
  optionOn: { borderColor: c.lime, backgroundColor: 'rgba(205,235,90,0.08)' },
  optionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,252,246,0.1)',
  },
  optionTitle: { fontFamily: f.bold, fontSize: 16, lineHeight: 22, color: c.surface },
  optionBody: { fontSize: 13, lineHeight: 19, color: c.pineMuted },
  darkField: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingRight: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255,252,246,0.08)',
  },
  darkInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingHorizontal: 15,
    fontFamily: f.medium,
    fontSize: 16,
    color: c.surface,
    ...noOutline,
  },
  fine: {
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,252,246,0.05)',
  },
  fineText: { fontSize: 13, lineHeight: 19, color: c.pineMuted },
  footer: { padding: 20, paddingTop: 8 },
});
