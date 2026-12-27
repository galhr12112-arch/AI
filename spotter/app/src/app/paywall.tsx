import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { DEV_TOOLS, BRAND, FREE_SMART_ACTIONS_PER_WEEK, privacyUrl, TERMS_URL } from '@/config';
import { track } from '@/services/analytics';
import { report } from '@/services/monitoring';
import { purchases } from '@/services/purchases';
import type { Offer } from '@/services/purchases.types';
import { isPro, useStore } from '@/store';
import { back } from '@/ui/hooks';
import { Button, Col, Header, Note, Press, Row, Rule, Screen, tap, Txt } from '@/ui/kit';
import { C, R, S } from '@/ui/theme';

const LEAD: Record<string, string> = { limit: `That was your ${FREE_SMART_ACTIONS_PER_WEEK} free smart changes for this week.`, swap: 'Get the right replacement every time a station is taken.', insights: 'See what your log is telling you, and what to do next.', muscles: 'See which muscles get enough work.', recovery: 'See what’s behind your recovery.', coach: 'Talk your training through with a coach that has read your log.' };
const PRO: [string, string][] = [
  ['Unlimited smart changes', 'Ranked swaps, busy-gym sessions, time limits and week rework, whenever you need them'],
  ['AI coach', 'Open questions answered from your own log. Needs a free account and your consent'],
  ['Findings with next steps', 'Plateaus, imbalances and what’s working, with the data behind each one'],
  ['Muscle and recovery detail', 'Weekly sets for every muscle and what’s still recovering'],
];
export default function Paywall() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const pro = useStore(isPro), dev = useStore((s) => s.devPro);
  const [offers, setOffers] = useState<Offer[] | null>(purchases.available ? null : []);
  const [sel, setSel] = useState<Offer['id']>('yearly');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = () => { setOffers(null); setMsg(null); purchases.offers().then((o) => { setOffers(o); if (o[0]) setSel(o[0].id); }).catch((e) => { report(e, 'offers'); setOffers([]); setMsg({ t: 'Couldn’t reach the App Store. Check your connection and try again.', bad: true }); }); };
  useEffect(() => { void track('paywall_viewed'); if (purchases.available) load(); }, []);
  const offer = offers?.find((o) => o.id === sel) ?? offers?.[0];
  const buy = async () => {
    if (!offer) return;
    setBusy(true); setMsg(null);
    try {
      const r = await purchases.purchase(offer);
      if (r === 'purchased') { void track('purchase_completed'); back(); }
      else if (r === 'pending') setMsg({ t: 'Your purchase is waiting for approval. Pro unlocks as soon as it goes through.' });
    } catch (e) { report(e, 'purchase'); setMsg({ t: 'The purchase didn’t go through. You haven’t been charged by us. Please try again.', bad: true }); }
    finally { setBusy(false); }
  };
  const restore = async () => { setBusy(true); setMsg(null); try { setMsg({ t: (await purchases.restore()) ? 'Pro is restored.' : 'No active subscription found for this Apple Account.' }); } catch (e) { report(e, 'restore'); setMsg({ t: 'Couldn’t restore right now. Please try again.', bad: true }); } finally { setBusy(false); } };

  if (pro) return <Screen footer={<Button label="Done" onPress={back} />}><Header title={BRAND.pro} onBack={back} /><Txt color={C.dim}>{dev ? 'Pro is switched on for this development build. Nothing was purchased.' : 'You have Pro. Thank you for supporting Spotter.'}</Txt>{dev ? null : <Button label="Manage subscription" kind="secondary" onPress={() => void purchases.manage()} />}</Screen>;
  const period = (o: Offer) => (o.id === 'yearly' ? 'year' : 'month');
  return (
    <Screen footer={<>
      {msg ? <Note tone={msg.bad ? 'bad' : 'info'}>{msg.t}</Note> : null}
      {offer ? <><Button label={offer.trial ? `Try it free for ${offer.trial}` : `Subscribe for ${offer.price} a ${period(offer)}`} loading={busy} onPress={() => void buy()} />
        <Txt v="caption" center>{offer.trial ? `Free for ${offer.trial}, then ${offer.price} a ${period(offer)}. ` : ''}Renews automatically until you cancel. Cancel in your Apple Account settings at least 24 hours before it renews.</Txt></>
        : purchases.available && offers?.length === 0 ? <Button label="Try again" kind="secondary" onPress={load} /> : null}
      <Row gap={0} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
        {purchases.available ? <Button label="Restore" kind="ghost" small onPress={() => void restore()} disabled={busy} /> : null}
        <Button label="Terms" kind="ghost" small onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)} />
        {privacyUrl() ? <Button label="Privacy" kind="ghost" small onPress={() => void WebBrowser.openBrowserAsync(privacyUrl())} /> : null}
      </Row></>}>
      <Header title={BRAND.pro} onBack={back} />
      <Txt v="display" style={{ fontSize: 38, lineHeight: 40 }}>{LEAD[from ?? ''] ?? 'A plan that keeps up with your day.'}</Txt>
      <Col gap={S.l}>{PRO.map(([t, d]) => <Row key={t} style={{ alignItems: 'flex-start' }}><Check size={20} color={C.accent} strokeWidth={3} style={{ marginTop: 1 }} /><View style={{ flex: 1 }}><Txt v="strong">{t}</Txt><Txt v="small">{d}</Txt></View></Row>)}</Col>
      <Rule />
      <Txt v="small">Free for good: your plan, automatic targets, unlimited logging, the full library, records, charts, manual swaps, lighter-day adjustments and data export.</Txt>
      {offers === null ? <ActivityIndicator color={C.accent} /> : offers.length ? <Col gap={S.s}>{offers.map((o) => { const on = o.id === offer?.id; return (
        <Press key={o.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { tap(); setSel(o.id); }} style={{ borderRadius: R.m, borderWidth: 1.5, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accentSoft : C.surface, padding: S.l }}><Row between><View><Txt v="strong">{o.id === 'yearly' ? 'Yearly' : 'Monthly'}</Txt>{o.perMonth ? <Txt v="small">Works out at {o.perMonth} a month</Txt> : null}</View><Txt v="heading">{o.price}<Txt v="small"> / {period(o)}</Txt></Txt></Row></Press>); })}</Col>
        : !purchases.available ? <Note>Subscriptions aren’t switched on in this build, so nothing can be bought here. Everything listed as free works fully.</Note> : null}
      {DEV_TOOLS && !purchases.available ? <Button label="Open settings to preview Pro" kind="ghost" small onPress={() => router.push('/settings')} /> : null}
    </Screen>
  );
}
