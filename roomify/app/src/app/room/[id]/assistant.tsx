import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { styleById } from "../../../../../shared/catalog";
import { api, errorText, type Message, type Project, type Proposal } from "../../../lib/api";
import { requestId, useProject } from "../../../lib/project";
import { useSession } from "../../../lib/session";
import { C, F, R } from "../../../lib/theme";
import { Button, Chip, IconButton, Loading, Notice, Page, T, useToast } from "../../../ui/kit";
import { useLocked } from "../../../ui/StylePicker";

const STARTERS = ["Make my room look more expensive", "Make my small room look bigger", "Turn this into a gaming setup", "Create a luxury bedroom"];

export default function Assistant() {
  const { id, say } = useLocalSearchParams<{ id: string; say?: string }>(), i = useSafeAreaInsets();
  const { project, setProject, error, load } = useProject(id), { config, refresh } = useSession(), toast = useToast(), locked = useLocked();
  const [text, setText] = useState(say ?? ""), [sending, setSending] = useState<string | null>(null), [fail, setFail] = useState<string | null>(null), [acting, setActing] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const n = project?.messages.length ?? 0;
  useEffect(() => { const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: n > 0 }), 60); return () => clearTimeout(t); }, [n, sending, fail]);
  if (!project) return <Page back={`/room/${id}`} title="">{error ? <Notice tone="danger" text={error.text} action="Try again" onAction={() => void load()} /> : <Loading label="Opening the assistant" />}</Page>;

  const send = async (t = text) => {
    const body = t.trim();
    if (!body || sending) return;
    setSending(body); setText(""); setFail(null);
    try { const r = await api<{ messages: Message[] }>(`/projects/${id}/assistant`, { json: { text: body }, timeout: 75_000 }); setProject((p) => (p ? { ...p, messages: r.messages } : p)); void refresh(); }
    catch (e) { setText(body); setFail(errorText(e)); } finally { setSending(null); }
  };
  const make = async (m: Message, p: Proposal) => {
    if (locked(p.style)) { router.push("/plans"); return; }
    setActing(m.id);
    try {
      const last = [...project.versions].reverse().find((v) => v.status === "done");
      // Same style: edit the latest version. New style: start again from the original photo.
      await api<{ project: Project }>(`/projects/${id}/versions`, { json: { style: p.style, instructions: p.instructions.slice(0, 500), fromVersionId: last?.style === p.style ? last.id : undefined, requestId: `chat-${m.id}-${requestId()}` } });
      if (p.scene) await api(`/projects/${id}/scene`, { method: "PUT", json: { patch: p.scene } }).catch(() => {});
      void refresh(); router.replace(`/room/${id}`);
    } catch (e) { toast(errorText(e)); setActing(null); }
  };
  const show3d = async (m: Message, p: Proposal) => { setActing(m.id); try { await api(`/projects/${id}/scene`, { method: "PUT", json: { patch: { style: p.style, ...p.scene } } }); router.push(`/room/${id}/3d`); } catch (e) { toast(errorText(e)); } setActing(null); };

  const bubble = (role: string, body: string, key: string) => <View key={key} style={{ alignSelf: role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", backgroundColor: role === "user" ? C.ink : C.paper, borderRadius: 20, borderBottomRightRadius: role === "user" ? 6 : 20, borderBottomLeftRadius: role === "user" ? 20 : 6, paddingHorizontal: 17, paddingVertical: 13 }}><T color={role === "user" ? C.paper : C.ink}>{body}</T></View>;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: C.plaster }}>
      <Page back={`/room/${id}`} title="Design assistant" scroll={false}>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 16, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          {!config?.assistant.available && <Notice text="The design assistant isn't switched on for this server yet." />}
          {!n && !sending && config?.assistant.available && <View style={{ gap: 16, paddingTop: 12 }}><T v="title">What would you change?</T><T soft>Say it the way you'd tell a friend. You'll see a suggestion before anything is made.</T><View style={{ gap: 8, alignItems: "flex-start" }}>{STARTERS.map((s) => <Chip key={s} label={s} onPress={() => void send(s)} />)}</View></View>}
          {project.messages.map((m) => (
            <View key={m.id} style={{ gap: 10 }}>
              {bubble(m.role, m.body, "b")}
              {m.proposal && <View style={{ backgroundColor: C.wash, borderRadius: R.md, padding: 16, gap: 12, maxWidth: 460 }}><View style={{ gap: 3 }}><T v="strong">{styleById(m.proposal.style)?.name}</T><T v="small" soft>{m.proposal.instructions}</T></View>
                {config?.redesign.available && <Button label="Create this version" busy={acting === m.id} disabled={!!acting} onPress={() => void make(m, m.proposal!)} />}
                <Button kind={config?.redesign.available ? "text" : "primary"} icon="cube" label="Show it in the 3D room" disabled={!!acting} onPress={() => void show3d(m, m.proposal!)} /></View>}
            </View>
          ))}
          {sending && <>{bubble("user", sending, "s")}<View accessibilityLiveRegion="polite" accessibilityLabel="The assistant is thinking" style={{ alignSelf: "flex-start", backgroundColor: C.paper, borderRadius: 20, padding: 16 }}><ActivityIndicator color={C.ink} /></View></>}
          {fail && <Notice tone="danger" text={fail} />}
        </ScrollView>
        <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-end", paddingBottom: Math.max(i.bottom, 14) }}>
          <TextInput value={text} onChangeText={setText} multiline maxLength={800} editable={!!config?.assistant.available} placeholder="Describe a change" placeholderTextColor={C.soft} accessibilityLabel="Describe a change"
            onKeyPress={(e) => { const k = e.nativeEvent as { key: string; shiftKey?: boolean }; if (Platform.OS === "web" && k.key === "Enter" && !k.shiftKey) { e.preventDefault(); void send(); } }}
            style={{ flex: 1, minHeight: 54, maxHeight: 140, borderRadius: 27, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingTop: 15, paddingBottom: 15, fontFamily: F.body, fontSize: 16.500, color: C.ink }} />
          <IconButton name="send" label="Send" size={54} active={!!text.trim()} onPress={() => void send()} />
        </View>
      </Page>
    </KeyboardAvoidingView>
  );
}
