import { ArrowLeft, Check, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { EQUIPMENT_PRESETS } from '@/content/labels';
import type { Gym } from '@/engine/types';
import { uid } from '@/engine/util';
import { removeGym, saveGym, updateProfile, useStore } from '@/store';
import { EquipmentPicker } from '@/ui/equipment';
import { back, plural } from '@/ui/hooks';
import { Button, Chip, Col, Field, Header, ListRow, Note, Row, Rule, Screen, Section, Sheet, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
export default function Gyms() {
  const { gyms, profile } = useStore();
  const [e, setE] = useState<Gym | null>(null);
  const exists = !!e && gyms.some((g) => g.id === e.id);
  return (
    <Screen>
      <Header title="Gyms" onBack={back} backIcon={ArrowLeft} />
      <Txt color={C.dim}>Swaps and plans only use what the selected gym has.</Txt>
      <View>{gyms.map((g, i) => <View key={g.id}>{i ? <Rule /> : null}<ListRow title={g.name} detail={g.equipment.length ? plural(g.equipment.length, 'equipment type') : 'Bodyweight only'} selected={g.id === profile?.activeGymId} icon={g.id === profile?.activeGymId ? Check : undefined} onPress={() => setE(g)} right={<Txt v="small" color={C.accentText}>Edit</Txt>} /></View>)}</View>
      <Button label="Add a gym" icon={Plus} kind="secondary" onPress={() => setE({ id: uid(), name: '', equipment: EQUIPMENT_PRESETS[0]!.equipment })} />
      <Note>Changing gym or equipment affects swaps straight away. To rebuild your whole plan around it, use Change plan.</Note>
      <Sheet open={!!e} onClose={() => setE(null)} title={exists ? 'Edit gym' : 'New gym'} footer={<><Button label="Save" disabled={!e?.name.trim()} onPress={() => { saveGym({ ...e!, name: e!.name.trim() }); setE(null); }} />{exists && e!.id !== profile?.activeGymId ? <Row gap={S.s}><Button label="Train here" kind="secondary" icon={Check} style={{ flex: 1 }} onPress={() => { saveGym(e!); updateProfile({ activeGymId: e!.id }); setE(null); }} /><Button label="Delete" kind="danger" icon={Trash2} onPress={() => { removeGym(e!.id); setE(null); }} /></Row> : null}</>}>
        {e ? <Col gap={S.xl}><Field label="Name" value={e.name} onChangeText={(name) => setE({ ...e, name })} placeholder="Gym near work" maxLength={40} />
          <Section title="Start from"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{EQUIPMENT_PRESETS.map((p) => <Chip key={p.id} label={p.name} onPress={() => setE({ ...e, equipment: p.equipment })} />)}</Row></Section>
          <EquipmentPicker value={e.equipment} onChange={(equipment) => setE({ ...e, equipment })} /></Col> : null}
      </Sheet>
    </Screen>
  );
}
