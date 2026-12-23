import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, errorText, setSignedOutHandler, setToken, type AppConfig, type User } from "./api";
import { prefs, tokenStore } from "./store";

interface Session {
  ready: boolean; offline: string | null; user: User | null; config: AppConfig | null; onboarded: boolean;
  retry(): void; refresh(): Promise<void>; finishOnboarding(): void;
  /** Makes sure there is an account (a guest one if needed) before saving anything. */
  ensureUser(): Promise<User>;
  authenticate(kind: "login" | "signup", email: string, password: string): Promise<void>;
  signOut(): Promise<void>; deleteAccount(): Promise<void>; consent(): Promise<void>;
}
const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false), [offline, setOffline] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null), [config, setConfig] = useState<AppConfig | null>(null), [onboarded, setOnboarded] = useState(false);
  const pending = useRef<Promise<User> | null>(null);
  const [attempt, setAttempt] = useState(0);

  const accept = useCallback(async (r: { token: string; user: User }) => { setToken(r.token); await tokenStore.set(r.token); setUser(r.user); return r.user; }, []);
  const forget = useCallback(async () => { setToken(null); setUser(null); await tokenStore.clear().catch(() => {}); }, []);
  useEffect(() => { setSignedOutHandler(() => void forget()); }, [forget]);

  useEffect(() => {
    let live = true;
    (async () => {
      setOffline(null);
      const [t, seen] = await Promise.all([tokenStore.get().catch(() => null), prefs.get("onboarded")]);
      if (!live) return;
      setOnboarded(seen === "1");
      try {
        // Free hosts sleep; the first request can take most of a minute.
        const c = await api<AppConfig>("/config", { timeout: 75_000 });
        if (!live) return;
        setConfig(c);
        if (t) { setToken(t); const me = await api<{ user: User }>("/me").catch((e) => { if (e instanceof ApiError && e.status === 401) return null; throw e; }); if (live && me) setUser(me.user); }
      } catch (e) { if (live) setOffline(errorText(e)); }
      if (live) setReady(true);
    })();
    return () => { live = false; };
  }, [attempt]);

  const value = useMemo<Session>(() => ({
    ready, offline, user, config, onboarded,
    retry: () => { setReady(false); setAttempt((n) => n + 1); },
    refresh: async () => { const r = await api<{ user: User }>("/me").catch(() => null); if (r) setUser(r.user); },
    finishOnboarding: () => { setOnboarded(true); void prefs.set("onboarded", "1"); },
    ensureUser: () => { if (user) return Promise.resolve(user); pending.current ??= api<{ token: string; user: User }>("/auth/guest", { method: "POST" }).then(accept).finally(() => { pending.current = null; }); return pending.current; },
    authenticate: async (kind, email, password) => { await accept(await api(`/auth/${kind}`, { json: { email, password } })); },
    signOut: async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); await forget(); },
    deleteAccount: async () => { await api("/me", { method: "DELETE" }); await forget(); },
    consent: async () => { await api("/me/consent", { method: "POST" }); setUser((u) => (u ? { ...u, consented: true } : u)); },
  }), [ready, offline, user, config, onboarded, accept, forget]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
