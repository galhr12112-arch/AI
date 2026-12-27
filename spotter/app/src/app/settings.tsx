import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, ChevronRight, CloudOff, CloudUpload, Dumbbell, FileDown, LogOut, Mail, Shield, SlidersHorizontal, Sparkles, Trash2, UserRound } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Platform, Linking, View } from 'react-native';
import { DEV_TOOLS, DOWNLOAD, PREVIEW, BRAND, privacyUrl, TERMS_URL, VERSION } from '@/config';
import { GOAL_LABEL } from '@/content/labels';
import { appleDeletionCode } from '@/services/apple';
import { purchases } from '@/services/purchases';
import { play, saveSound, say, useSound } from '@/services/sound';
import { supabase } from '@/services/supabase';
import { activeGym, deleteAccount, isPro, resetLocal, setDevPro, signOut, syncNow, unsyncedCount, updateProfile, useStore } from '@/store';
import { back, plural } from '@/ui/hooks';
import { Button, Chip, Confirm, Field, Header, ListRow, Note, Row, Rule, Screen, Section, Sheet, Toggle, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

const Go = <ChevronRight size={19} color={C.faint} />;
const List = ({ children }: { children: ReactNode[] }) => <View>{children.filter(Boolean).map((c, i) => <View key={i}>{i ? <Rule /> : null}{c}</View>)}</View>;
export default function Settings() {
  const { profile, user, sync, lastSynced, devPro } = useStore();
  const pro = useStore(isPro), gym = useStore((s) => activeGym(s));
  const sound = useSound();
  const [name, setName] = useState<string | null>(null);
  const [ask, setAsk] = useState<null | 'out' | 'account' | 'local'>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!profile) return null;
  const pending = ask === 'out' ? unsyncedCount() : 0;
  const leave = () => { setAsk(null); router.dismissAll?.(); router.replace('/onboarding'); };
  const status = sync === 'syncing' ? 'Backing up…' : sync === 'error' ? 'Couldn’t back up. We’ll keep trying.' : lastSynced ? `Backed up at ${new Date(lastSynced).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}` : 'Not backed up yet';
  return (
    <Screen>
      <Header title="Settings" onBack={back} backIcon={ArrowLeft} />
      <Section title="You"><List>{[
        <ListRow icon={UserRound} title="Name" value={profile.name || 'Add'} onPress={() => setName(profile.name)} />,
        <ListRow icon={SlidersHorizontal} title="Goal and plan" value={GOAL_LABEL[profile.goal]} onPress={() => router.push('/plan-settings')} right={Go} />,
        <ListRow icon={Dumbbell} title="Gyms and equipment" value={gym?.name} onPress={() => router.push('/gyms')} right={Go} />,
        <Row between style={{ minHeight: 60 }}><Txt v="strong">Units</Txt><Row gap={S.s}><Chip label="kg" on={profile.units === 'kg'} onPress={() => updateProfile({ units: 'kg' })} /><Chip label="lb" on={profile.units === 'lb'} onPress={() => updateProfile({ units: 'lb' })} /></Row></Row>,
      ]}</List></Section>

      <Section title="Sound"><List>{[
        <Row between style={{ minHeight: 64 }}><View style={{ flex: 1 }}><Txt v="strong">Sound effects</Txt><Txt v="small">Timer start, countdown, rest over and finished workouts</Txt></View><Toggle label="Sound effects" on={sound.effects} onChange={(on) => { void saveSound({ effects: on }); if (on) play('done'); }} /></Row>,
        <Row between style={{ minHeight: 64 }}><View style={{ flex: 1 }}><Txt v="strong">Spoken cues</Txt><Txt v="small">Says your rest time, the last 10 seconds and what’s next</Txt></View><Toggle label="Spoken cues" on={sound.voice} onChange={(on) => { void saveSound({ voice: on }); if (on) say('Spoken cues are on'); }} /></Row>,
      ]}</List></Section>

      {DOWNLOAD ? null : <Section title="Subscription"><List>{[
        <ListRow icon={Sparkles} title={pro ? BRAND.pro : 'Free plan'} detail={pro ? (devPro ? 'Developer preview, not a purchase' : 'Active') : 'See what Pro adds'} onPress={() => router.push('/paywall')} right={Go} />,
        pro && !devPro ? <ListRow title="Manage or cancel" detail="Opens your Apple Account subscriptions" onPress={() => void purchases.manage()} right={Go} /> : null,
      ]}</List></Section>}

      <Section title="Account and backup"><List>{user ? [
        <ListRow icon={CloudUpload} title={user.email ?? 'Signed in'} detail={status} onPress={() => void syncNow()} right={<Txt v="small" color={C.accentText}>Back up now</Txt>} />,
        <ListRow icon={LogOut} title="Sign out" onPress={() => setAsk('out')} />,
      ] : [
        supabase ? <ListRow icon={CloudOff} title="Sign in or create account" detail="Your training is only on this phone right now" onPress={() => router.push('/auth')} right={Go} /> : <ListRow icon={CloudOff} title="Saved on this device" detail={DOWNLOAD ? 'Only in this browser. Save a backup now and then.' : 'Accounts and backup aren’t connected in this build'} onPress={DOWNLOAD ? () => router.push('/data') : undefined} />,
      ]}</List></Section>

      <Section title="Privacy and data"><List>{[
        DOWNLOAD ? null : <Row between style={{ minHeight: 64 }}><View style={{ flex: 1 }}><Txt v="strong">AI coach data sharing</Txt><Txt v="small">{profile.aiConsentAt ? 'On. Your training summary is sent to Anthropic when you ask a question.' : 'Off. We’ll ask before anything is sent.'}</Txt></View><Toggle label="AI coach data sharing" on={!!profile.aiConsentAt} onChange={(on) => (on ? router.push('/coach') : updateProfile({ aiConsentAt: null }))} /></Row>,
        supabase ? <Row between style={{ minHeight: 64 }}><View style={{ flex: 1 }}><Txt v="strong">Share usage counts</Txt><Txt v="small">Which features get used, with no name, email or training data</Txt></View><Toggle label="Share usage counts" on={profile.analyticsOptIn} onChange={(on) => updateProfile({ analyticsOptIn: on })} /></Row> : null,
        <ListRow icon={FileDown} title="Backup, import and export" onPress={() => router.push('/data')} right={Go} />,
        privacyUrl() ? <ListRow icon={Shield} title="Privacy policy" onPress={() => void WebBrowser.openBrowserAsync(privacyUrl())} right={Go} /> : null,
        DOWNLOAD ? null : <ListRow icon={Shield} title="Terms of use" onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)} right={Go} />,
        BRAND.supportEmail ? <ListRow icon={Mail} title="Contact support" onPress={() => void Linking.openURL(`mailto:${BRAND.supportEmail}`)} right={Go} /> : null,
        user ? <ListRow icon={Trash2} danger title="Delete account" detail="Removes your account and all training data" onPress={() => setAsk('account')} /> : <ListRow icon={Trash2} danger title="Erase all data" detail="Starts the app from scratch" onPress={() => setAsk('local')} />,
      ]}</List></Section>
      {err ? <Note tone="bad">{err}</Note> : null}
      {DEV_TOOLS ? <Section title={PREVIEW ? 'Preview' : 'Developer'}><Row between><View style={{ flex: 1 }}><Txt v="strong">Preview Pro</Txt><Txt v="small">For testing only. No purchase is made.</Txt></View><Toggle label="Preview Pro" on={devPro} onChange={(v) => void setDevPro(v)} /></Row></Section> : null}
      <Txt v="caption">{BRAND.name} {VERSION}. General fitness guidance, not medical advice. Talk to a doctor before starting if you have a health condition or an injury.</Txt>

      <Sheet open={name !== null} onClose={() => setName(null)} title="Your name" footer={<Button label="Save" onPress={() => { updateProfile({ name: name!.trim() }); setName(null); }} />}><Field label="First name" value={name ?? ''} onChangeText={setName} maxLength={40} autoFocus /></Sheet>
      <Confirm open={ask === 'out'} onClose={() => setAsk(null)} title="Sign out?" body={pending ? `${plural(pending, 'change')} haven’t been backed up yet and will be lost. Back up first if you’re online.` : 'Your training is backed up. It’s removed from this phone until you sign in again.'} danger={pending > 0} action="Sign out" onConfirm={async () => { await signOut(); leave(); }} />
      <Confirm open={ask === 'account'} onClose={() => setAsk(null)} danger title="Delete your account?" body={`Your account and every workout, plan and check-in are permanently deleted.${pro ? ' This doesn’t cancel your subscription. Cancel it in your Apple Account settings too.' : ''}`} action="Delete account" onConfirm={async () => { try {
        const apple = Platform.OS === 'ios' && (await supabase!.auth.getSession()).data.session?.user.app_metadata.providers?.includes('apple');
        const code = apple ? await appleDeletionCode() : undefined;
        if (code === null) { setAsk(null); return; } // They closed Apple's sheet, so they've changed their mind.
        await deleteAccount(code); leave();
      } catch { setAsk(null); setErr('Your account wasn’t deleted. Check your connection and try again.'); } }} />
      <Confirm open={ask === 'local'} onClose={() => setAsk(null)} danger title="Erase everything?" body="Every workout, plan and check-in on this device is deleted. There’s no backup to restore from. Export your data first if you might want it." action="Erase all data" onConfirm={async () => { await resetLocal(); leave(); }} />
    </Screen>
  );
}
