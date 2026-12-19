import { useState } from "react";
import { api } from "../api";
import { Icon, ProBadge, Segmented, Sheet, useApp } from "../ui";
import { fmt, showWeight } from "../util";

export function Settings({ onEditPlan }: { onEditPlan: () => void }) {
  const { me, setMe, toast, openPaywall, config } = useApp();
  const p = me.profile!;
  const b = me.billing;
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<"system" | "light" | "dark">(() => (localStorage.getItem("fc-theme") as "light" | "dark") ?? "system");
  const [name, setName] = useState(me.name);
  const [deleting, setDeleting] = useState(false);
  const [customKcal, setCustomKcal] = useState(p.customKcal ? String(p.customKcal) : "");

  function changeTheme(t: "system" | "light" | "dark") {
    setTheme(t);
    if (t === "system") {
      localStorage.removeItem("fc-theme");
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem("fc-theme", t);
      document.documentElement.dataset.theme = t;
    }
  }

  async function saveProfile(patch: Partial<typeof p>, msg: string) {
    try {
      setMe(await api.saveProfile({ ...p, ...patch }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function portal() {
    setBusy(true);
    try {
      const { url } = await api.portal();
      location.href = url;
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : "");

  return (
    <div className="screen settings">
      <header className="screen-head">
        <h1>Settings</h1>
      </header>

      <section className="card membership">
        <div className="card-head">
          <h2>Membership</h2>
          {b.pro ? <ProBadge /> : <span className="muted">Free</span>}
        </div>
        {b.pro ? (
          <>
            {b.status === "trialing" ? (
              <p>
                Free trial until <b>{fmtDate(b.trialEnd)}</b>. If you don't add a payment method, it just ends. No charge.
              </p>
            ) : b.cancelAtPeriodEnd ? (
              <p>
                Pro ends on <b>{fmtDate(b.periodEnd)}</b>. You won't be charged again.
              </p>
            ) : (
              <p>
                Pro ({b.interval === "year" ? "yearly" : "monthly"}) renews on <b>{fmtDate(b.periodEnd)}</b>.
              </p>
            )}
            <button className="btn btn-block" onClick={portal} disabled={busy}>
              Manage billing or cancel
            </button>
            <p className="fine">Cancel, switch plans, update your card or download invoices. Takes two taps.</p>
          </>
        ) : (
          <>
            {b.status === "past_due" || b.status === "unpaid" ? (
              <p>Your last payment failed, so Pro is paused.</p>
            ) : (
              <p>
                You're on Free: {config.freeDailyScans} AI scans a day, unlimited manual logging, and your data is always exportable.
              </p>
            )}
            <button className="btn btn-primary btn-block" onClick={() => openPaywall()}>
              {b.trialAvailable ? `Try Pro free for ${config.prices.trialDays} days` : "Upgrade to Pro"}
            </button>
            {b.hasCustomer && (
              <button className="link small" onClick={portal} disabled={busy}>
                Billing history and invoices
              </button>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Your plan</h2>
          <button className="btn btn-small" onClick={onEditPlan}>
            <Icon name="edit" size={16} /> Edit
          </button>
        </div>
        <dl className="kv">
          <div>
            <dt>Goal</dt>
            <dd>{p.goal === "lose" ? "Lose weight" : p.goal === "gain" ? "Gain weight" : "Maintain"}</dd>
          </div>
          {p.goalWeightKg != null && (
            <div>
              <dt>Goal weight</dt>
              <dd>{showWeight(p.goalWeightKg, p.units)}</dd>
            </div>
          )}
          {p.goal !== "maintain" && (
            <div>
              <dt>Pace</dt>
              <dd>{p.units === "imperial" ? `${Math.round((p.paceKgPerWeek / 0.4536) * 10) / 10} lb` : `${p.paceKgPerWeek} kg`} / week</dd>
            </div>
          )}
        </dl>
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            const v = customKcal ? Math.round(Number(customKcal)) : null;
            if (v != null && (v < 800 || v > 8000)) {
              toast("Enter a target between 800 and 8,000 kcal.", "error");
              return;
            }
            saveProfile({ customKcal: v }, v ? `Daily target set to ${fmt(v)} kcal.` : "Using your calculated target.");
          }}
        >
          <span>Custom calorie target (optional)</span>
          <div className="row gap">
            <input type="number" inputMode="numeric" placeholder="Calculated for you" value={customKcal} onChange={(e) => setCustomKcal(e.target.value)} />
            <button className="btn">Save</button>
          </div>
          <small className="muted">Leave empty to use your personal calculation. We never go below a safe minimum.</small>
        </form>
      </section>

      <section className="card">
        <h2>Preferences</h2>
        <div className="field">
          <span>Units</span>
          <Segmented
            label="Units"
            value={p.units}
            onChange={(v) => saveProfile({ units: v }, "Units updated.")}
            options={[
              { value: "metric", label: "Metric" },
              { value: "imperial", label: "Imperial" },
            ]}
          />
        </div>
        <div className="field">
          <span>Appearance</span>
          <Segmented
            label="Appearance"
            value={theme}
            onChange={changeTheme}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </div>
      </section>

      <section className="card">
        <h2>Account</h2>
        <form
          className="field"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setMe(await api.rename(name));
              toast("Name saved.");
            } catch (err) {
              toast((err as Error).message, "error");
            }
          }}
        >
          <span>Name</span>
          <div className="row gap">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            <button className="btn" disabled={name === me.name}>
              Save
            </button>
          </div>
        </form>
        <p className="muted">{me.email}</p>
        <a className="btn btn-block" href="/api/export.csv" download>
          <Icon name="download" size={18} /> Export all my data (CSV)
        </a>
        <button
          className="btn btn-block"
          onClick={async () => {
            await api.logout();
            location.reload();
          }}
        >
          Sign out
        </button>
        <button className="link danger small" onClick={() => setDeleting(true)}>
          Delete my account
        </button>
      </section>

      <p className="fine center">
        Forkcast provides estimates for general wellness, not medical advice. Talk to a healthcare professional before major diet changes.
      </p>
      <p className="fine center" data-testid="server-info">
        Version {config.version} · AI scanning:{" "}
        {config.aiStatus === "missing_key"
          ? "off (no key)"
          : config.aiStatus === "key_rejected"
            ? "off (key rejected)"
            : `${config.aiProvider === "gemini" ? "Gemini" : "Claude"}${config.aiStatus === "ready" ? ", key verified" : ""}`}
      </p>

      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}
    </div>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const { me, toast } = useApp();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open onClose={onClose} title="Delete account">
      <p>
        This permanently deletes your account, food log, weigh-ins and saved meals.{" "}
        {me.billing.pro && "Your subscription will be canceled immediately. "}This can't be undone.
      </p>
      <p className="muted">Tip: export your data from Settings first.</p>
      <label className="field">
        <span>Enter your password to confirm</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </label>
      <button
        className="btn btn-danger btn-block"
        disabled={!password || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api.deleteAccount(password);
            location.reload();
          } catch (e) {
            toast((e as Error).message, "error");
            setBusy(false);
          }
        }}
      >
        Permanently delete
      </button>
    </Sheet>
  );
}
