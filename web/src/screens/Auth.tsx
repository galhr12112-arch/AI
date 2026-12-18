import { useState, type FormEvent } from "react";
import { api, type AppConfig, type Me } from "../api";
import { Icon, Logo } from "../ui";

export function AuthScreen({ config, onAuthed }: { config: AppConfig; onAuthed: (m: Me) => void }) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      onAuthed(mode === "signup" ? await api.signup(email, password, name) : await api.login(email, password));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="landing">
      <header className="landing-head">
        <Logo />
        <button className="link" onClick={() => setMode(mode === "signup" ? "login" : "signup")}>
          {mode === "signup" ? "Sign in" : "Create account"}
        </button>
      </header>

      <section className="hero">
        <p className="eyebrow">AI calorie tracking, done honestly</p>
        <h1>
          Snap it. Fix it.
          <br />
          <span className="ember-text">See where it's heading.</span>
        </h1>
        <p className="lede">
          Photograph your meal and Forkcast breaks it into items you can adjust. It asks about the oil and sauces cameras miss, and it learns your real
          metabolism from your own data.
        </p>
      </section>

      <ul className="value-list">
        <li>
          <span className="vi">
            <Icon name="camera" />
          </span>
          <div>
            <b>{config.freeDailyScans} free AI scans every day</b>
            <span>No paywall before your first photo. Manual logging is free forever.</span>
          </div>
        </li>
        <li>
          <span className="vi">
            <Icon name="edit" />
          </span>
          <div>
            <b>Correct it in plain words</b>
            <span>"No rice, and it was two eggs." Corrections never cost a scan.</span>
          </div>
        </li>
        <li>
          <span className="vi">
            <Icon name="chart" />
          </span>
          <div>
            <b>A forecast, not just a counter</b>
            <span>See the date you'll reach your goal, based on what your body actually does.</span>
          </div>
        </li>
      </ul>

      <form className="card auth-card" onSubmit={submit} noValidate>
        <h2>{mode === "signup" ? "Create your free account" : "Welcome back"}</h2>
        {mode === "signup" && (
          <label className="field">
            <span>First name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={60} />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 8 : 1}
            required
          />
          {mode === "signup" && <small className="muted">At least 8 characters.</small>}
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "One moment…" : mode === "signup" ? "Get started free" : "Sign in"}
        </button>
        <p className="fine">
          {mode === "signup" ? "Already have an account? " : "New to Forkcast? "}
          <button type="button" className="link" onClick={() => setMode(mode === "signup" ? "login" : "signup")}>
            {mode === "signup" ? "Sign in" : "Create one"}
          </button>
        </p>
      </form>

      <p className="fine center">
        Pro is {config.prices.monthly}/month or {config.prices.yearly}/year, one price for everyone. Cancel in two taps from Settings.
        <br />
        Forkcast gives estimates, not medical advice.
      </p>
    </div>
  );
}
