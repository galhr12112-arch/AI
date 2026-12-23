import { useLocalSearchParams } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { TextInput, View } from "react-native";
import { ApiError, errorText } from "../lib/api";
import { useSession } from "../lib/session";
import { C, F, R } from "../lib/theme";
import { Button, goBack, Notice, Page, T, useToast } from "../ui/kit";

export default function AuthScreen() {
  const q = useLocalSearchParams<{ mode?: string }>(), { authenticate, user } = useSession(), toast = useToast(), pass = useRef<ComponentRef<typeof TextInput>>(null);
  const [mode, setMode] = useState<"signup" | "login">(q.mode === "login" ? "login" : "signup"), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<{ t: string; taken?: boolean } | null>(null);
  const up = mode === "signup";
  const go = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr({ t: "Enter a valid email address." });
    if (up && password.length < 8) return setErr({ t: "Use at least 8 characters for your password." });
    if (!password) return setErr({ t: "Enter your password." });
    setBusy(true); setErr(null);
    try { await authenticate(mode, email.trim(), password); toast(up ? "Account created" : "Signed in"); goBack("/you"); } catch (e) { setErr({ t: errorText(e), taken: e instanceof ApiError && e.code === "email_taken" }); setBusy(false); }
  };
  const field = { height: 56, borderRadius: R.md, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, fontFamily: F.medium, fontSize: 17, color: C.ink } as const;
  return (
    <Page back="/you" max={440}>
      <View style={{ gap: 6 }}><T v="title">{up ? "Create your account" : "Welcome back"}</T><T soft>{user?.guest ? "The rooms you've made here come with you." : up ? "Free. No card needed." : "Sign in to see your rooms."}</T></View>
      <View style={{ gap: 7 }}><T v="small">Email</T><TextInput value={email} onChangeText={setEmail} accessibilityLabel="Email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" returnKeyType="next" onSubmitEditing={() => pass.current?.focus()} style={field} /></View>
      <View style={{ gap: 7 }}><T v="small">Password</T>
        <View><TextInput ref={pass} value={password} onChangeText={setPassword} accessibilityLabel="Password" secureTextEntry={!show} autoCapitalize="none" autoComplete={up ? "new-password" : "current-password"} textContentType={up ? "newPassword" : "password"} returnKeyType="go" onSubmitEditing={() => void go()} style={[field, { paddingRight: 80 }]} />
          <View style={{ position: "absolute", right: 0, top: 1 }}><Button kind="text" label={show ? "Hide" : "Show"} onPress={() => setShow(!show)} style={{ paddingHorizontal: 16 }} /></View></View>
        {up && <T v="small" soft>At least 8 characters. We can't reset it by email yet, so save it somewhere safe.</T>}</View>
      {err && <Notice tone="danger" text={err.t} action={err.taken ? "Sign in instead" : undefined} onAction={() => { setMode("login"); setErr(null); }} />}
      <Button label={up ? "Create account" : "Sign in"} busy={busy} onPress={() => void go()} />
      <Button kind="text" label={up ? "I already have an account" : "Create a new account"} onPress={() => { setMode(up ? "login" : "signup"); setErr(null); }} />
    </Page>
  );
}
