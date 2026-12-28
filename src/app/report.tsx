import React, { useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Download, Printer, Share2 } from 'lucide-react-native';
import { useApp } from '../state/AppProvider';
import { reportData, reportHtml, reportText } from '../lib/report';
import { saveTextFile } from '../lib/files';
import { localDay } from '../lib/model';
import { colors as c, fonts as f, radius, shadow } from '../lib/theme';
import { Button, IconButton, Segmented, Type } from '../components/ui';
import { closeScreen } from '../components/Frame';

type Range = '7' | '14' | '30' | '90';
const ranges: Range[] = ['7', '14', '30', '90'];

// A period of the journal as one page to print, save as a PDF or send before an appointment.
export default function ReportScreen() {
  const params = useLocalSearchParams<{ days?: string }>();
  const { meals, readings, doses, settings, notify } = useApp();
  const [range, setRange] = useState<Range>(
    ranges.includes(params.days as Range) ? (params.days as Range) : '14',
  );
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(900);
  const data = useMemo(
    () => reportData({ meals, readings, doses, settings, days: Number(range) }),
    [meals, readings, doses, settings, range],
  );
  const html = useMemo(() => reportHtml(data), [data]);
  const text = useMemo(() => reportText(data), [data]);
  const empty = !data.stats.count && data.carbsPerDay === null && !data.insulin;

  const print = () => {
    const page = frame.current?.contentWindow;
    if (!page) return notify('The report is still loading.');
    page.focus();
    page.print();
  };
  const download = () =>
    saveTextFile(`carbsy-report-${localDay(new Date())}.html`, html, 'text/html').catch(() =>
      notify('Couldn’t save the report.'),
    );
  const share = () =>
    Share.share({ message: text, title: 'Carbsy report' }).catch(() =>
      notify('Couldn’t open the share sheet.'),
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={s.top}>
        <IconButton label="Back" icon={ArrowLeft} onPress={closeScreen} />
        <Type kind="eyebrow" accessibilityRole="header" style={{ fontSize: 11.5 }}>
          Report for your care team
        </Type>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.controls}>
          <Segmented
            label="Period"
            value={range}
            onChange={setRange}
            options={ranges.map((key) => ({ key, label: `${key} days` }))}
          />
          <View style={s.actions}>
            {Platform.OS === 'web' ? (
              <>
                <Button label="Save a copy" icon={Download} variant="outline" onPress={download} />
                <Button label="Print or save as PDF" icon={Printer} onPress={print} />
              </>
            ) : (
              <Button label="Share the summary" icon={Share2} onPress={share} />
            )}
          </View>
        </View>
        {empty && (
          <Type kind="small" style={{ textAlign: 'center' }}>
            Nothing was logged in the last {range} days, so this report is mostly blank. Try a
            longer period.
          </Type>
        )}
        {Platform.OS === 'web' ? (
          <View style={[s.paper, { height }]}>
            {React.createElement('iframe', {
              ref: frame,
              title: 'Report preview',
              srcDoc: html,
              // The report is our own markup with every logged word escaped; no scripts run in it.
              sandbox: 'allow-same-origin allow-modals',
              onLoad: () => {
                const doc = frame.current?.contentDocument;
                if (doc) setHeight(doc.documentElement.scrollHeight + 2);
              },
              style: { border: 0, width: '100%', height: '100%', display: 'block' },
            })}
          </View>
        ) : (
          <View style={[s.paper, { padding: 18 }]}>
            <Type selectable style={s.plain}>
              {text}
            </Type>
          </View>
        )}
        <Type kind="caption" style={{ textAlign: 'center', maxWidth: 520, alignSelf: 'center' }}>
          The report is made on this device from your own entries. Nothing is sent anywhere until
          you print, save or share it.
        </Type>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  content: {
    padding: 20,
    paddingTop: 8,
    paddingBottom: 40,
    gap: 18,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  // Allowed to shrink to the screen, so the buttons wrap under each other on a phone.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, flexShrink: 1, maxWidth: '100%' },
  paper: {
    backgroundColor: c.white,
    borderRadius: radius.md,
    ...shadow.card,
    overflow: 'hidden',
  },
  plain: { fontFamily: f.monoRegular, fontSize: 12.5, lineHeight: 19, color: c.ink },
});
