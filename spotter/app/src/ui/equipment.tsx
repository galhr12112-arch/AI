import { EQUIPMENT_GROUPS, EQUIPMENT_LABEL } from '@/content/labels';
import type { Equipment } from '@/engine/types';
import { Chip, Col, Row, Txt } from './kit';
import { C, S } from './theme';
export function EquipmentPicker({ value, onChange }: { value: Equipment[]; onChange: (e: Equipment[]) => void }) {
  return <Col gap={S.xl}>{EQUIPMENT_GROUPS.map((g) => <Col key={g.title} gap={S.s}><Txt v="small" color={C.dim}>{g.title}</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{g.items.map((e) => { const on = value.includes(e); return <Chip key={e} label={EQUIPMENT_LABEL[e]} on={on} onPress={() => onChange(on ? value.filter((x) => x !== e) : [...value, e])} />; })}</Row></Col>)}</Col>;
}
