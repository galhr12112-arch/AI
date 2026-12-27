import * as Apple from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { appleAvailable, signInWithApple } from '@/services/apple';
import { report } from '@/services/monitoring';
import { supabase } from '@/services/supabase';
import { back } from '@/ui/hooks';
import { Button, Col, Empty, Field, Header, Note, Row, Screen, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

type Mode = 'in' | 'up' | 'confirm' | 'forgot' | 'reset';
const TITLE: Record<Mode, string> = { in: 'Sign in', up: 'Create account', confirm: 'Check your email', forgot: 'Reset password', reset: 'Choose a new password' };
const friendly = (e: any): string => {
  const c = e?.code as string | undefined;
  if (c === 'invalid_credentials') return 'That email and password don’t match.';
  if (c === 'email_not_confirmed') return 'Your email isn’t confirmed yet. Enter the code we sent you.';
  if (c === 'otp_expired') return 'That code is wrong or has expired. Ask for a new one.';
  if (c === 'weak_password') return 'Choose a stronger password: at least 10 characters.';
  if (c === 'over_email_send_rate_limit' || c === 'over_request_rate_limit' || e?.status === 429) return 'Too many tries. Wait a few minutes and try again.';
  if (c === 'same_password') return 'That’s your current password. Choose a different one.';
  return 'Something went wrong. Check your connection and try again.';
};
export default function Auth() {
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [info, setInfo] = useState<string | null>(null), [apple, setApple] = useState(false);
  useEffect(() => { void appleAvailable().then(setApple).catch(() => {}); }, []);
  if (!supabase) return <Screen><Header title="Accounts" onBack={back} /><Empty title="Accounts aren’t set up in this build" body="Your training is saved on this device. Backup and sync switch on once the app is connected to its server." /></Screen>;
  const auth = supabase.auth, mail = email.trim().toLowerCase();
  const okMail = /^\S+@\S+\.\S+$/.test(mail), okPw = pw.length >= 10, okCode = /^\d{6}$/.test(code);
  const go = (m: Mode) => { setMode(m); setErr(null); setInfo(null); setCode(''); };
  const run = async (f: () => Promise<{ error: any } | void>) => { setBusy(true); setErr(null); setInfo(null); try { const r = await f(); if (r?.error) throw r.error; } catch (e: any) { if (e?.code === 'email_not_confirmed') setMode('confirm'); else if (!e?.code) report(e, 'auth'); setErr(friendly(e)); } finally { setBusy(false); } };
  const submit = () => run(async () => {
    if (mode === 'in') { const r = await auth.signInWithPassword({ email: mail, password: pw }); if (!r.error) back(); return r; }
    if (mode === 'up') { const r = await auth.signUp({ email: mail, password: pw }); if (!r.error) { if (r.data.session) back(); else go('confirm'); } return r; }
    if (mode === 'confirm') { const r = await auth.verifyOtp({ email: mail, token: code, type: 'signup' }); if (!r.error) back(); return r; }
    if (mode === 'forgot') { const r = await auth.resetPasswordForEmail(mail); if (!r.error) { setPw(''); go('reset'); } return r; }
    const r = await auth.verifyOtp({ email: mail, token: code, type: 'recovery' });
    if (r.error) return r;
    const u = await auth.updateUser({ password: pw });
    if (!u.error) back();
    return u;
  });
  const ready = mode === 'forgot' ? okMail : mode === 'confirm' ? okCode : mode === 'reset' ? okCode && okPw : mode === 'up' ? okMail && okPw : okMail && !!pw;
  return (
    <Screen>
      <Header title={TITLE[mode]} onBack={back} />
      <Txt color={C.dim}>{mode === 'confirm' || mode === 'reset' ? `If ${mail} can be used, a 6-digit code is on its way.` : mode === 'forgot' ? 'We’ll email you a code.' : 'An account backs up your training and lets you use the AI coach. You don’t need one to train.'}</Txt>
      {apple && (mode === 'in' || mode === 'up') ? <Apple.AppleAuthenticationButton buttonType={mode === 'in' ? Apple.AppleAuthenticationButtonType.SIGN_IN : Apple.AppleAuthenticationButtonType.SIGN_UP} buttonStyle={Apple.AppleAuthenticationButtonStyle.WHITE} cornerRadius={14} style={{ height: 54 }} onPress={() => void run(async () => { if (await signInWithApple()) back(); })} /> : null}
      <Col gap={S.l}>
        {mode === 'in' || mode === 'up' || mode === 'forgot' ? <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="username" /> : <Field label="6-digit code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" />}
        {mode === 'in' || mode === 'up' || mode === 'reset' ? <Field label={mode === 'reset' ? 'New password' : 'Password'} value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} textContentType={mode === 'in' ? 'password' : 'newPassword'} onSubmitEditing={() => ready && void submit()} error={mode !== 'in' && pw && !okPw ? 'At least 10 characters' : null} /> : null}
        {err ? <Note tone="bad">{err}</Note> : info ? <Note>{info}</Note> : null}
        <Button label={{ in: 'Sign in', up: 'Create account', confirm: 'Confirm', forgot: 'Send code', reset: 'Save password' }[mode]} disabled={!ready} loading={busy} onPress={() => void submit()} />
      </Col>
      <Row gap={0} between style={{ flexWrap: 'wrap' }}>
        {mode === 'in' ? <><Button label="Create account" kind="ghost" small onPress={() => go('up')} /><Button label="Forgot password" kind="ghost" small onPress={() => go('forgot')} /></> : <Button label="Back to sign in" kind="ghost" small onPress={() => go('in')} />}
        {mode === 'confirm' ? <Button label="Send a new code" kind="ghost" small onPress={() => void run(async () => { const r = await auth.resend({ type: 'signup', email: mail }); if (!r.error) setInfo('A new code is on its way.'); return r; })} /> : null}
      </Row>
    </Screen>
  );
}
