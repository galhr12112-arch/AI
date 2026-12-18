import { useState } from "react";
import { api } from "../api";
import { Icon, Sheet, useApp } from "../ui";

const ROWS: [string, string | boolean, string | boolean][] = [
  ["AI photo and description scans", "per day", "Unlimited"],
  ["Free plain-language corrections", true, true],
  ["Food search, quick add, saved meals", true, true],
  ["Weight trend and calorie history", true, true],
  ["Export all your data", true, true],
  ["Goal-date forecast", false, true],
  ["Adaptive metabolism and target", false, true],
  ["Weekly insights", false, true],
  ["Fiber, sugar and sodium tracking", false, true],
];

function parsePrice(s: string): number | null {
  const n = Number(s.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function Paywall({ open, reason, onClose }: { open: boolean; reason?: string; onClose: () => void }) {
  const { me, config, toast } = useApp();
  const [interval, setPeriod] = useState<"month" | "year">("year");
  const [busy, setBusy] = useState(false);
  const { monthly, yearly, trialDays } = config.prices;
  const m = parsePrice(monthly);
  const y = parsePrice(yearly);
  const savings = m && y ? Math.round((1 - y / (m * 12)) * 100) : null;
  const perMonth = y ? `${monthly.replace(/[0-9.,]+/, (y / 12).toFixed(2))}` : null;
  const trial = me.billing.trialAvailable && trialDays > 0;

  async function go() {
    setBusy(true);
    try {
      const { url } = await api.checkout(interval);
      location.href = url;
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Forkcast Pro"
      full
      footer={
        <>
          <button className="btn btn-primary btn-block btn-lg" onClick={go} disabled={busy || !config.billingEnabled}>
            {busy ? "Opening secure checkout…" : trial ? `Start ${trialDays}-day free trial` : `Continue with ${interval === "year" ? "yearly" : "monthly"}`}
          </button>
          <p className="fine center">
            {!config.billingEnabled
              ? "Subscriptions aren't switched on for this server yet."
              : trial
                ? `No card needed for the trial. Add one only if you want to continue. Then ${interval === "year" ? `${yearly}/year` : `${monthly}/month`}.`
                : `${interval === "year" ? `${yearly} billed yearly` : `${monthly} billed monthly`}. Cancel anytime in Settings.`}
          </p>
        </>
      }
    >
      <div className="paywall">
        <h3 className="pw-title">Know where you're headed.</h3>
        {reason && <p className="pw-reason">{reason}</p>}
        <div className="plans" role="radiogroup" aria-label="Billing period">
          <button role="radio" aria-checked={interval === "year"} className={`plan ${interval === "year" ? "on" : ""}`} onClick={() => setPeriod("year")}>
            {savings != null && savings > 0 && <span className="save">Save {savings}%</span>}
            <b>Yearly</b>
            <span className="price">{yearly}</span>
            {perMonth && <small>{perMonth}/month</small>}
          </button>
          <button role="radio" aria-checked={interval === "month"} className={`plan ${interval === "month" ? "on" : ""}`} onClick={() => setPeriod("month")}>
            <b>Monthly</b>
            <span className="price">{monthly}</span>
            <small>per month</small>
          </button>
        </div>
        <table className="compare">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Feature</span>
              </th>
              <th scope="col">Free</th>
              <th scope="col">Pro</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, free, pro]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{cell(free === "per day" ? `${config.freeDailyScans}/day` : free)}</td>
                <td className="pro-col">{cell(pro)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="promises">
          <li>
            <Icon name="check" size={16} /> One price for everyone. No hidden weekly plans.
          </li>
          <li>
            <Icon name="check" size={16} /> Cancel in two taps from Settings, no email or support ticket needed.
          </li>
          <li>
            <Icon name="check" size={16} /> Your data stays yours: export it anytime, even on Free.
          </li>
        </ul>
      </div>
    </Sheet>
  );
}

function cell(v: string | boolean) {
  if (v === true) return <Icon name="check" size={18} label="Included" />;
  if (v === false) return <span className="muted" aria-label="Not included">—</span>;
  return v;
}
