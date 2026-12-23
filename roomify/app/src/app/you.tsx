import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { errorText } from "../lib/api";
import { useSession } from "../lib/session";
import { C, R } from "../lib/theme";
import { Icon } from "../ui/icons";
import { Button, Row, Sheet, T, TabPage, Tap, useToast } from "../ui/kit";

export default function You() {
  const { user, config, refresh, signOut, deleteAccount } = useSession(), toast = useToast();
  const [sheet, setSheet] = useState<null | "out" | "delete">(null), [busy, setBusy] = useState(false);
  const uid = user?.id;
  useFocusEffect(useCallback(() => { if (uid) void refresh(); }, [uid]));
  const plan = config?.plans.find((p) => p.id === (user?.plan ?? "free"))!, used = user?.usage.designsUsed ?? 0, limit = user?.usage.designsLimit ?? plan.dailyDesigns;
  const run = async (f: () => Promise<void>, msg: string) => { setBusy(true); try { await f(); toast(msg); } catch (e) { toast(errorText(e)); } setBusy(false); setSheet(null); };
  const line = (label: string, go: () => void, danger = false) => <Tap key={label} accessibilityLabel={label} onPress={go} style={{ minHeight: 58, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: C.line }}><T v="strong" color={danger ? C.danger : C.ink}>{label}</T><Icon name="next" size={19} color={danger ? C.danger : C.soft} /></Tap>;
  return (
    <TabPage max={1080}>
      <View style={{ width: "100%", maxWidth: 600, gap: 26 }}>
        <View style={{ gap: 6 }}><T v="title">{user?.email ? "Your account" : "You're using Roomify as a guest"}</T><T soft>{user?.email ?? "Create a free account to keep your rooms if you change phone or clear your browser."}</T></View>
        {!user?.email && <Row><Button label="Create account" onPress={() => router.push("/auth")} style={{ flex: 1 }} /><Button kind="quiet" label="Sign in" onPress={() => router.push("/auth?mode=login")} style={{ flex: 1 }} /></Row>}
        <View style={{ backgroundColor: C.ink, borderRadius: R.lg, padding: 22, gap: 14 }}>
          <Row style={{ justifyContent: "space-between" }}><T v="heading" color={C.paper}>{plan.name} plan</T><T v="small" color="#B9C4BC">Resets at midnight UTC</T></Row>
          <View accessible accessibilityLabel={`${used} of ${limit} redesigns used today`} style={{ flexDirection: "row", gap: 5 }}>{limit <= 12 ? Array.from({ length: limit }, (_, k) => <View key={k} style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: k < used ? "rgba(248,249,246,.22)" : C.citron }} />) : <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: "rgba(248,249,246,.22)" }}><View style={{ width: `${Math.max(0, 100 - (used / limit) * 100)}%`, height: 10, borderRadius: 5, backgroundColor: C.citron }} /></View>}</View>
          <T color={C.paper}>{`${Math.max(0, limit - used)} of ${limit} redesigns left today`}</T>
        </View>
        <View style={{ borderBottomWidth: 1, borderBottomColor: C.line }}>
          {line("Plans", () => router.push("/plans"))}
          {line("How we handle your photos", () => router.push("/privacy"))}
          {line("Credits", () => router.push("/credits"))}
          {user?.email ? line("Sign out", () => setSheet("out")) : null}
          {user ? line(user.email ? "Delete account" : "Delete my data", () => setSheet("delete"), true) : null}
        </View>
      </View>
      <Sheet open={sheet === "out"} onClose={() => setSheet(null)} title="Sign out?"><T soft>Your rooms stay in your account.</T><Button label="Sign out" busy={busy} onPress={() => void run(signOut, "Signed out")} /></Sheet>
      <Sheet open={sheet === "delete"} onClose={() => setSheet(null)} title={user?.email ? "Delete your account?" : "Delete your data?"}><T soft>Every photo, room and design is deleted from our database straight away. You can't undo this.</T><Button kind="danger" label="Delete everything" busy={busy} onPress={() => void run(deleteAccount, "Everything has been deleted")} /><Button kind="quiet" label="Keep it" onPress={() => setSheet(null)} /></Sheet>
    </TabPage>
  );
}
