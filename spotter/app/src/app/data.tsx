import { ArrowLeft, Download, Upload } from 'lucide-react-native';
import { useState } from 'react';
import { exportCsv, importCsv, type ImportResult } from '@/engine/importer';
import { completed } from '@/engine/history';
import type { Units } from '@/engine/types';
import { track } from '@/services/analytics';
import { PREVIEW } from '@/config';
import { pickCsv, shareText } from '@/services/files';
import { importWorkouts, useStore } from '@/store';
import { back, plural } from '@/ui/hooks';
import { Button, Chip, Col, Header, Note, Row, Screen, Section, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
export default function DataScreen() {
  const { workouts, profile, today, gyms, plan, checkins } = useStore();
  const [text, setText] = useState<string | null>(null), [units, setUnits] = useState<Units>(profile?.units ?? 'kg');
  const [r, setR] = useState<ImportResult | null>(null), [done, setDone] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
  const n = completed(workouts).length;
  const parse = (t: string, u: Units) => { try { setR(importCsv(t, u)); setErr(null); } catch (e: any) { setR(null); setErr(e.message); } };
  const pick = async () => { setErr(null); setDone(null); try { const t = await pickCsv(); if (t !== null) { setText(t); parse(t, units); } } catch (e: any) { setErr(e?.message ?? 'Couldn’t open that file.'); } };
  const share = (f: () => Promise<void>) => f().catch(() => setErr('Couldn’t create the file. Please try again.'));
  return (
    <Screen>
      <Header title="Your data" onBack={back} backIcon={ArrowLeft} />
      <Section title="Bring your history">
        <Txt color={C.dim}>Export a CSV from Strong or Hevy, then choose it here. Your targets, records and trends start from what you’ve already done.</Txt>
        <Button label="Choose CSV file" icon={Upload} kind="secondary" onPress={() => void pick()} />
        {err ? <Note tone="bad">{err}</Note> : null}{done ? <Note tone="accent">{done}</Note> : null}
        {r && text ? <Col gap={S.m}>
          {r.source === 'Strong' ? <Col gap={S.s}><Txt v="small">Which units did you use in Strong?</Txt><Row gap={S.s}>{(['kg', 'lb'] as const).map((u) => <Chip key={u} label={u === 'kg' ? 'Kilograms' : 'Pounds'} on={units === u} onPress={() => { setUnits(u); parse(text, u); }} />)}</Row></Col> : null}
          <Txt v="strong">{plural(r.workouts.length, 'workout')}, {plural(r.sets, 'set')} ready to import from {r.source}</Txt>
          {r.unmatched.length ? <Txt v="small">Not imported, because we don’t have a matching exercise: {r.unmatched.slice(0, 8).map((u) => `${u.name} (${plural(u.sets, 'set')})`).join(', ')}{r.unmatched.length > 8 ? `, and ${r.unmatched.length - 8} more` : ''}.</Txt> : null}
          <Button label={`Import ${plural(r.workouts.length, 'workout')}`} disabled={!r.workouts.length} onPress={() => { importWorkouts(r.workouts); void track('import_completed'); setDone(`${plural(r.workouts.length, 'workout')} imported.`); setR(null); setText(null); }} />
        </Col> : null}
      </Section>
      <Section title="Take it with you">
        <Txt color={C.dim}>{plural(n, 'workout')} on this device. Export is free and always will be.</Txt>
        <Button label={PREVIEW ? 'Copy workouts (CSV)' : 'Export workouts (CSV)'} icon={Download} kind="secondary" disabled={!n} onPress={() => void share(() => shareText(`spotter-workouts-${today}.csv`, exportCsv(workouts, profile?.units ?? 'kg'), 'text/csv'))} />
        <Button label={PREVIEW ? 'Copy everything (JSON)' : 'Export everything (JSON)'} icon={Download} kind="secondary" onPress={() => void share(() => shareText(`spotter-data-${today}.json`, JSON.stringify({ profile, gyms, plan, workouts, checkins }, null, 2), 'application/json'))} />
      </Section>
    </Screen>
  );
}
