import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type AppConfig, type Me } from "./api";
import { AppContext, Icon, Spinner } from "./ui";
import { AuthScreen } from "./screens/Auth";
import { Onboarding } from "./screens/Onboarding";
import { Today } from "./screens/Today";
import { Progress } from "./screens/Progress";
import { Settings } from "./screens/Settings";
import { Paywall } from "./screens/Paywall";

type Tab = "today" | "progress" | "settings";

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get("tab") as Tab) || "today");
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: "ok" | "error" }[]>([]);
  const [paywall, setPaywall] = useState<{ open: boolean; reason?: string }>({ open: false });
  const [editingPlan, setEditingPlan] = useState(false);

  const toast = useCallback((msg: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    // One toast at a time: the newest replaces the last, so they never pile up over content.
    setToasts([{ id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 5000 : 2600);
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const cfg = await api.config();
      setConfig(cfg);
      try {
        setMe(await api.me());
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setMe(null);
        else throw e;
      }
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Returning from Stripe Checkout: pull the fresh subscription state.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const checkout = params.get("checkout");
    if (!checkout || !me) return;
    history.replaceState(null, "", location.pathname);
    if (checkout === "success") {
      api
        .syncBilling()
        .then((m) => {
          setMe(m);
          toast(m.billing.pro ? "Welcome to Forkcast Pro." : "Payment received. Your Pro access will appear in a moment.");
        })
        .catch(() => toast("We couldn't confirm your subscription yet. Pull to refresh in a minute.", "error"));
    } else if (checkout === "cancel") {
      toast("Checkout canceled. You weren't charged.");
    }
  }, [me, toast]);

  // Theme preference
  useEffect(() => {
    const t = localStorage.getItem("fc-theme");
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  }, []);

  const refreshMe = useCallback(async () => setMe(await api.me()), []);
  const openPaywall = useCallback((reason?: string) => setPaywall({ open: true, reason }), []);

  if (loadError) {
    return (
      <div className="center-screen">
        <p>{loadError}</p>
        <button className="btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  }
  if (!config || me === undefined) {
    return (
      <div className="center-screen">
        <Spinner />
      </div>
    );
  }

  const toastLayer = (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.msg}
        </div>
      ))}
    </div>
  );

  if (!me) {
    return (
      <>
        <AuthScreen config={config} onAuthed={setMe} />
        {toastLayer}
      </>
    );
  }

  const ctx = { me, config, setMe, refreshMe, toast, openPaywall };

  if (!me.profile || editingPlan) {
    return (
      <AppContext.Provider value={ctx}>
        <Onboarding
          initial={me.profile}
          onDone={(m) => {
            setMe(m);
            setEditingPlan(false);
            setTab("today");
          }}
          onCancel={me.profile ? () => setEditingPlan(false) : undefined}
        />
        {toastLayer}
      </AppContext.Provider>
    );
  }

  return (
    <AppContext.Provider value={ctx}>
      <div className="app">
        <main className="app-main">
          {tab === "today" && <Today />}
          {tab === "progress" && <Progress />}
          {tab === "settings" && <Settings onEditPlan={() => setEditingPlan(true)} />}
        </main>
        <nav className="tabbar" aria-label="Main">
          {(
            [
              ["today", "today", "Today"],
              ["progress", "chart", "Progress"],
              ["settings", "gear", "Settings"],
            ] as const
          ).map(([id, icon, label]) => (
            <button key={id} className={tab === id ? "on" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
              <Icon name={icon} size={22} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
      <Paywall open={paywall.open} reason={paywall.reason} onClose={() => setPaywall({ open: false })} />
      {toastLayer}
    </AppContext.Provider>
  );
}
