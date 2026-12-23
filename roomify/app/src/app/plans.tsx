import { useState } from "react";
import { View } from "react-native";
import { api, errorText } from "../lib/api";
import { useSession } from "../lib/session";
import { C, R } from "../lib/theme";
import { Icon } from "../ui/icons";
import { Button, Page, Row, T, useToast, useWide } from "../ui/kit";

export default function Plans() {
  const { config, user, ensureUser } = useSession(), wide = useWide(), toast = useToast(), [asked, setAsked] = useState<string[]>([]), [busy, setBusy] = useState<string | null>(null);
  const mine = user?.plan ?? "free";
  const want = async (plan: string) => { setBusy(plan); try { await ensureUser(); await api("/waitlist", { json: { plan } }); setAsked((a) => [...a, plan]); } catch (e) { toast(errorText(e)); } setBusy(null); };
  return (
    <Page back="/you" title="Plans" max={wide ? 1080 : 560}>
      <View style={{ gap: 8 }}><T v="title">Paid plans aren't open yet</T><T soft style={{ maxWidth: 560 }}>All ten styles are free for now, with a daily limit. Nothing here can charge you. Tell us which plan you'd want and we'll count your vote.</T></View>
      <View style={{ flexDirection: wide ? "row" : "column", gap: 14, alignItems: "stretch" }}>
        {config!.plans.map((p) => {
          const dark = p.id === "pro", fg = dark ? C.paper : C.ink;
          return (
            <View key={p.id} style={{ flex: wide ? 1 : undefined, backgroundColor: dark ? C.ink : C.paper, borderRadius: R.lg, padding: 24, gap: 18 }}>
              <Row style={{ justifyContent: "space-between", alignItems: "baseline" }}><T v="heading" color={fg}>{p.name}</T><Row style={{ gap: 4, alignItems: "baseline" }}><T v="title" color={dark ? C.citron : C.ink}>{p.price ?? "$0"}</T>{p.price && <T v="small" color={dark ? "#B9C4BC" : C.soft}>a month</T>}</Row></Row>
              <View style={{ gap: 11, flex: wide ? 1 : undefined }}>{p.perks.map((k) => <Row key={k} style={{ alignItems: "flex-start" }}><Icon name="check" size={20} color={dark ? C.citron : C.ink} /><T color={fg} style={{ flex: 1 }}>{k}</T></Row>)}</View>
              {p.id === mine ? <Button kind={dark ? "accent" : "quiet"} label="Your plan" disabled /> : p.id === "free" ? null : <Button kind={dark ? "accent" : "quiet"} label={asked.includes(p.id) ? "Thanks, noted" : `I'd want ${p.name}`} disabled={asked.includes(p.id)} busy={busy === p.id} onPress={() => void want(p.id)} />}
            </View>
          );
        })}
      </View>
    </Page>
  );
}
