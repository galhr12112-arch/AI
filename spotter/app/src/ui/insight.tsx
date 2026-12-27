import { useState } from 'react';
import type { Insight } from '@/engine/analytics';
import { humanDates } from './hooks';
import { Col, Dot, Press, Row, tap, Txt } from './kit';
import { C, S } from './theme';
export function InsightItem({ i }: { i: Insight }) {
  const [open, setOpen] = useState(false);
  return <Press scale={0.99} accessibilityState={{ expanded: open }} onPress={() => { tap(); setOpen(!open); }}><Col gap={5} style={{ paddingVertical: S.m }}>
    <Row gap={S.s}><Dot color={i.tone === 'win' ? C.good : i.tone === 'watch' ? C.warn : C.dim} /><Txt v="strong" style={{ flex: 1, fontSize: 17 }}>{i.title}</Txt></Row>
    <Txt color={C.dim}>{i.body}</Txt><Txt>{i.next}</Txt>
    {open ? i.evidence.map((e) => <Txt key={e} v="small">{humanDates(e)}</Txt>) : <Txt v="small" color={C.accentText}>What this is based on</Txt>}
  </Col></Press>;
}
