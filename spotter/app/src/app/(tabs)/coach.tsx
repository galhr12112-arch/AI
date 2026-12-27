import { router } from 'expo-router';
import { ArrowUp, CornerDownRight, Sparkles } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DOWNLOAD, privacyUrl } from '@/config';
import { ACTION_LABEL, answerLocally, coachSnapshot, type CoachAction, type CoachContext } from '@/engine/localCoach';
import { track } from '@/services/analytics';
import { askCloudCoach, CoachError } from '@/services/coach';
import { supabase } from '@/services/supabase';
import { hydrate, isPro, updateProfile, useStore } from '@/store';
import { AdaptSheet } from '@/ui/adapt';
import { humanDates } from '@/ui/hooks';
import { Button, Chip, Col, Note, Press, Row, Sheet, tap, Txt } from '@/ui/kit';
import { SwapSheet } from '@/ui/swap';
import { C, F, GUTTER, MAX_WIDTH, R, S } from '@/ui/theme';
import * as WebBrowser from 'expo-web-browser';

interface Msg { id: number; role: 'user' | 'assistant'; text: string; from?: 'phone' | 'ai'; action?: CoachAction | null; evidence?: string[]; failed?: boolean; retry?: string }
let nextId = 1;

export default function Coach() {
  const i = useSafeAreaInsets();
  const { profile, plan, workouts, checkins, today, user } = useStore();
  const pro = useStore(isPro);
  const p = profile!;
  const session = useMemo(() => { const w = workouts.find((x) => x.status === 'active') ?? workouts.find((x) => x.status === 'planned' && x.date === today); return w ? hydrate(w) : null; }, [workouts, today]);
  const ctx: CoachContext = { profile: p, plan, workouts, checkins, today, session };
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState<string | null>(null);
  const [act, setAct] = useState<CoachAction | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const cloud = !!supabase && !!user && pro;
  const update = (id: number, f: (m: Msg) => Msg) => setMsgs((ms) => ms.map((m) => (m.id === id ? f(m) : m)));

  const askAI = async (text: string, history: Msg[]) => {
    const id = nextId++;
    setMsgs((ms) => [...ms, { id, role: 'assistant', from: 'ai', text: '' }]);
    setBusy(true);
    try {
      const turns = [...history.filter((m) => m.text && !m.failed).slice(-10).map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: text }];
      const action = await askCloudCoach(turns, coachSnapshot(ctx), (t) => update(id, (m) => ({ ...m, text: m.text + t })));
      update(id, (m) => ({ ...m, action, text: m.text || (action ? 'Here’s a change you could make.' : 'I don’t have an answer for that one.') }));
      void track('coach_message');
    } catch (e) { update(id, (m) => ({ ...m, failed: true, text: e instanceof CoachError ? e.message : 'The coach is unavailable right now.', retry: text })); }
    finally { setBusy(false); }
  };
  const send = (raw: string) => {
    const text = raw.trim().slice(0, 1000);
    if (!text || busy) return;
    if (cloud && !p.aiConsentAt) { setConsent(text); return; }
    setQ('');
    const history = msgs;
    setMsgs((ms) => [...ms, { id: nextId++, role: 'user', text }]);
    if (cloud) void askAI(text, history);
    else { const a = answerLocally(text, ctx); setMsgs((ms) => [...ms, { id: nextId++, role: 'assistant', from: 'phone', text: a.text, action: a.action ?? null, evidence: a.evidence }]); }
  };
  const run = (a: CoachAction) => { if (a.type === 'reorganize') router.push('/week'); else setAct(a); };
  const ideas = session ? ['Why these weights today?', 'I only have 25 minutes', 'The gym is packed', 'I slept badly', 'How is my week going?'] : ['How is my week going?', 'What are my recent records?', 'Am I recovered?', 'How is my chest volume?'];
  const swapItem = act?.type === 'swap' ? session?.exercises.find((x) => x.exerciseId === act.exerciseId) : undefined;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView ref={scroll} onContentSizeChange={() => msgs.length && scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ flexGrow: 1, paddingTop: i.top + S.l, paddingHorizontal: GUTTER, paddingBottom: S.l, gap: S.l, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}>
        <View><Txt v="title">Coach</Txt><Txt v="small">{cloud ? 'AI coach with your training log. It can make mistakes.' : 'Quick answers, worked out on this device from your log.'}</Txt></View>
        {!msgs.length ? <Col gap={S.xl} style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Txt v="display" style={{ fontSize: 38, lineHeight: 40 }}>Ask about your training, or change today’s.</Txt>
          <Row gap={S.s} style={{ flexWrap: 'wrap' }}>{ideas.map((t) => <Chip key={t} label={t} onPress={() => send(t)} />)}</Row>
          {!cloud && !DOWNLOAD ? <Press onPress={() => (!pro ? router.push('/paywall?from=coach') : supabase ? router.push('/auth') : undefined)} disabled={pro && !supabase} scale={0.99}><Row style={{ alignItems: 'flex-start' }}><Sparkles size={19} color={C.accent} style={{ marginTop: 2 }} /><Txt v="small" style={{ flex: 1 }}>{!pro ? 'Pro adds an AI coach for open questions, follow-ups and longer explanations.' : supabase ? 'Sign in to talk to the AI coach.' : 'The AI coach isn’t connected in this build. Quick answers still work.'}</Txt></Row></Press> : null}
        </Col> : msgs.map((m) => m.role === 'user'
          ? <View key={m.id} style={{ alignSelf: 'flex-end', maxWidth: '84%', backgroundColor: C.raised, borderRadius: R.l, borderBottomRightRadius: 6, paddingHorizontal: S.l, paddingVertical: S.m }}><Txt>{m.text}</Txt></View>
          : <Col key={m.id} gap={S.s} style={{ paddingRight: S.l }}>
            <Txt accessibilityLiveRegion="polite" color={m.failed ? C.dim : C.text}>{m.text ? humanDates(m.text) : 'Reading your log…'}</Txt>
            {m.evidence?.length ? <View style={{ borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: S.m, gap: 2 }}>{m.evidence.map((e, k) => <Txt key={k} v="small">{humanDates(e)}</Txt>)}</View> : null}
            {m.action ? <Button label={ACTION_LABEL(m.action)} icon={CornerDownRight} kind="secondary" small onPress={() => run(m.action!)} /> : null}
            {m.retry ? <Button label="Try again" kind="secondary" small onPress={() => { const t = m.retry!; const before = msgs.filter((x) => x.id < m.id).slice(0, -1); setMsgs((ms) => ms.filter((x) => x.id !== m.id)); void askAI(t, before); }} /> : null}
          </Col>)}
      </ScrollView>
      <Row gap={S.s} style={{ paddingHorizontal: GUTTER, paddingVertical: S.s, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', alignItems: 'flex-end' }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Ask your coach" placeholderTextColor={C.faint} accessibilityLabel="Message to your coach" multiline maxLength={1000} submitBehavior="submit" onSubmitEditing={() => send(q)} returnKeyType="send" style={{ flex: 1, minHeight: 50, maxHeight: 120, borderRadius: 25, backgroundColor: C.surface, paddingHorizontal: S.l, paddingTop: 14, paddingBottom: 14, color: C.text, fontFamily: F.body, fontSize: 16 }} />
        <Press accessibilityLabel="Send" disabled={!q.trim() || busy} onPress={() => { tap(); send(q); }} style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={23} color={C.accentInk} strokeWidth={2.6} /></Press>
      </Row>
      {session && act && act.type !== 'swap' && act.type !== 'reorganize' ? <AdaptSheet key={JSON.stringify(act)} workout={session} open onClose={() => setAct(null)} initial={act.type === 'fit_time' ? { mode: 'time', minutes: act.minutes } : { mode: act.type }} /> : null}
      {session && act?.type === 'swap' ? <SwapSheet workout={session} item={swapItem} open onClose={() => setAct(null)} onMoved={() => {}} /> : null}
      <Sheet open={consent !== null} onClose={() => setConsent(null)} title="Share your log with the AI coach?" footer={<><Button label="Agree and ask" onPress={() => { const t = consent!; updateProfile({ aiConsentAt: new Date().toISOString() }); setConsent(null); setQ(''); const h = msgs; setMsgs((ms) => [...ms, { id: nextId++, role: 'user', text: t }]); void askAI(t, h); }} /><Button label="Not now" kind="ghost" onPress={() => setConsent(null)} /></>}>
        <Txt color={C.dim}>To answer, we send your messages and a summary of your training to Anthropic, which runs the Claude AI model.</Txt>
        <Col gap={S.s}><Txt v="strong">What’s sent</Txt><Txt color={C.dim}>Goal, experience, plan, recent workouts and records, weekly sets, and recovery check-ins (sleep, energy, soreness, pain flag).</Txt><Txt v="strong">What isn’t</Txt><Txt color={C.dim}>Your name and email. Don’t type anything in the chat you’d rather keep private.</Txt></Col>
        <Note>You can withdraw this in Settings at any time. Quick answers and all your targets keep working without it.</Note>
        {privacyUrl() ? <Button label="Privacy policy" kind="ghost" small onPress={() => void WebBrowser.openBrowserAsync(privacyUrl())} /> : null}
      </Sheet>
    </KeyboardAvoidingView>
  );
}
