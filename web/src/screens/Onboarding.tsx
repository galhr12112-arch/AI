import { useEffect, useState } from "react";
import { api, type Me, type Profile, type Targets } from "../api";
import { Icon, Logo, Segmented, Spinner, useApp } from "../ui";
import { cmToFtIn, fmt, ftInToCm, fromDisplayWeight, longDate, toDisplayWeight, weightUnit, localDate, shiftDate } from "../util";

const ACTIVITIES: { value: Profile["activity"]; label: string; hint: string }[] = [
  { value: "sedentary", label: "Mostly sitting", hint: "Desk job, little exercise" },
  { value: "light", label: "Lightly active", hint: "Walks, exercise 1–3 days a week" },
  { value: "moderate", label: "Active", hint: "Exercise 3–5 days a week" },
  { value: "active", label: "Very active", hint: "Hard training 6–7 days a week" },
  { value: "athlete", label: "Athlete", hint: "Physical job plus daily training" },
];

const DEFAULT: Profile = {
  sex: "female",
  birthYear: new Date().getFullYear() - 30,
  heightCm: 168,
  weightKg: 70,
  activity: "light",
  goal: "lose",
  paceKgPerWeek: 0.5,
  goalWeightKg: 64,
  units: navigator.language === "en-US" ? "imperial" : "metric",
  customKcal: null,
};

export function Onboarding({ initial, onDone, onCancel }: { initial: Profile | null; onDone: (m: Me) => void; onCancel?: () => void }) {
  const { toast } = useApp();
  const [p, setP] = useState<Profile>(initial ?? DEFAULT);
  const [step, setStep] = useState(0);
  const [plan, setPlan] = useState<Targets | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));
  const steps = p.goal === "maintain" ? ["goal", "body", "activity", "plan"] : ["goal", "body", "activity", "target", "plan"];
  const current = steps[step];

  useEffect(() => {
    if (current !== "plan") return;
    setPlan(null);
    setError(null);
    api.previewPlan(p).then(setPlan, (e) => setError(e.message));
  }, [current, p]);

  const next = () => setStep((s) => Math.min(steps.length - 1, s + 1));
  const back = () => (step === 0 ? onCancel?.() : setStep((s) => s - 1));

  async function finish() {
    setBusy(true);
    try {
      onDone(await api.saveProfile(p));
      toast(initial ? "Plan updated." : "You're all set. Log your first meal!");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const u = p.units;
  const { ft, inch } = cmToFtIn(p.heightCm);
  const age = new Date().getFullYear() - p.birthYear;
  const bodyValid = p.heightCm >= 100 && p.heightCm <= 250 && p.weightKg >= 30 && p.weightKg <= 350 && age >= 13 && age <= 110;
  const targetValid =
    p.goalWeightKg != null &&
    p.goalWeightKg >= 30 &&
    (p.goal === "lose" ? p.goalWeightKg < p.weightKg : p.goal === "gain" ? p.goalWeightKg > p.weightKg : true);

  return (
    <div className="onboard">
      <header className="onboard-head">
        {step > 0 || onCancel ? (
          <button className="icon-btn" onClick={back} aria-label="Back">
            <Icon name="chevronL" />
          </button>
        ) : (
          <Logo size={24} />
        )}
        <div className="steps" aria-label={`Step ${step + 1} of ${steps.length}`}>
          {steps.map((s, i) => (
            <i key={s} className={i <= step ? "on" : ""} />
          ))}
        </div>
      </header>

      {current === "goal" && (
        <section className="onboard-step">
          <h1>What's your goal?</h1>
          <p className="muted">You can change this any time.</p>
          <div className="choice-list">
            {(
              [
                ["lose", "Lose weight", "A steady, sustainable deficit"],
                ["maintain", "Maintain weight", "Eat well and hold steady"],
                ["gain", "Gain weight", "Build muscle with a lean surplus"],
              ] as const
            ).map(([v, l, h]) => (
              <button
                key={v}
                className={`choice ${p.goal === v ? "on" : ""}`}
                onClick={() => {
                  set("goal", v);
                  if (v === "maintain") set("goalWeightKg", null);
                  else if (p.goalWeightKg == null || (v === "lose" ? p.goalWeightKg >= p.weightKg : p.goalWeightKg <= p.weightKg))
                    set("goalWeightKg", Math.round((v === "lose" ? p.weightKg * 0.92 : p.weightKg * 1.05) * 10) / 10);
                  set("paceKgPerWeek", v === "gain" ? 0.25 : 0.5);
                }}
              >
                <b>{l}</b>
                <span>{h}</span>
              </button>
            ))}
          </div>
          <button className="btn btn-primary btn-block" onClick={next}>
            Continue
          </button>
        </section>
      )}

      {current === "body" && (
        <section className="onboard-step">
          <h1>About you</h1>
          <p className="muted">Used only to estimate how much energy you burn.</p>
          <Segmented
            label="Units"
            value={u}
            onChange={(v) => set("units", v)}
            options={[
              { value: "metric", label: "kg / cm" },
              { value: "imperial", label: "lb / ft" },
            ]}
          />
          <div className="field">
            <span>Sex (for the energy formula)</span>
            <Segmented
              label="Sex"
              value={p.sex}
              onChange={(v) => set("sex", v)}
              options={[
                { value: "female", label: "Female" },
                { value: "male", label: "Male" },
                { value: "unspecified", label: "Prefer not to say" },
              ]}
            />
          </div>
          <label className="field">
            <span>Year of birth</span>
            <input type="number" inputMode="numeric" value={p.birthYear} onChange={(e) => set("birthYear", Number(e.target.value))} />
          </label>
          {u === "metric" ? (
            <label className="field">
              <span>Height (cm)</span>
              <input type="number" inputMode="decimal" value={Math.round(p.heightCm)} onChange={(e) => set("heightCm", Number(e.target.value))} />
            </label>
          ) : (
            <div className="field">
              <span>Height</span>
              <div className="row gap">
                <label className="suffix">
                  <input
                    aria-label="Feet"
                    type="number"
                    inputMode="numeric"
                    value={ft}
                    onChange={(e) => set("heightCm", ftInToCm(Number(e.target.value), inch))}
                  />
                  <em>ft</em>
                </label>
                <label className="suffix">
                  <input
                    aria-label="Inches"
                    type="number"
                    inputMode="numeric"
                    value={inch}
                    onChange={(e) => set("heightCm", ftInToCm(ft, Number(e.target.value)))}
                  />
                  <em>in</em>
                </label>
              </div>
            </div>
          )}
          <label className="field">
            <span>Current weight ({weightUnit(u)})</span>
            <input
              type="number"
              inputMode="decimal"
              value={toDisplayWeight(p.weightKg, u)}
              onChange={(e) => set("weightKg", fromDisplayWeight(Number(e.target.value), u))}
            />
          </label>
          {!bodyValid && <p className="form-error">Please check these numbers. Forkcast is for people 13 and older.</p>}
          <button className="btn btn-primary btn-block" onClick={next} disabled={!bodyValid}>
            Continue
          </button>
        </section>
      )}

      {current === "activity" && (
        <section className="onboard-step">
          <h1>How active are you?</h1>
          <p className="muted">Pick your typical week. Forkcast Pro refines this from your real results.</p>
          <div className="choice-list">
            {ACTIVITIES.map((a) => (
              <button key={a.value} className={`choice ${p.activity === a.value ? "on" : ""}`} onClick={() => set("activity", a.value)}>
                <b>{a.label}</b>
                <span>{a.hint}</span>
              </button>
            ))}
          </div>
          <button className="btn btn-primary btn-block" onClick={next}>
            Continue
          </button>
        </section>
      )}

      {current === "target" && (
        <section className="onboard-step">
          <h1>{p.goal === "lose" ? "Where do you want to land?" : "What are you aiming for?"}</h1>
          <label className="field">
            <span>Goal weight ({weightUnit(u)})</span>
            <input
              type="number"
              inputMode="decimal"
              value={p.goalWeightKg == null ? "" : toDisplayWeight(p.goalWeightKg, u)}
              onChange={(e) => set("goalWeightKg", e.target.value ? fromDisplayWeight(Number(e.target.value), u) : null)}
            />
          </label>
          {!targetValid && (
            <p className="form-error">
              {p.goal === "lose" ? "Goal weight should be below your current weight." : "Goal weight should be above your current weight."}
            </p>
          )}
          <div className="field">
            <span>Pace</span>
            <div className="choice-list">
              {(p.goal === "lose"
                ? [
                    [0.25, "Relaxed", "Easiest to stick with"],
                    [0.5, "Steady", "Recommended for most people"],
                    [0.75, "Ambitious", "Harder; needs high protein"],
                  ]
                : [
                    [0.25, "Lean", "Minimizes fat gain"],
                    [0.5, "Faster", "For beginners and hard gainers"],
                  ]
              ).map(([v, l, h]) => (
                <button key={v} className={`choice ${p.paceKgPerWeek === v ? "on" : ""}`} onClick={() => set("paceKgPerWeek", v as number)}>
                  <b>
                    {l} · {u === "imperial" ? `${Math.round(((v as number) / 0.4536) * 10) / 10} lb` : `${v} kg`}/week
                  </b>
                  <span>{h}</span>
                </button>
              ))}
            </div>
          </div>
          <button className="btn btn-primary btn-block" onClick={next} disabled={!targetValid}>
            See my plan
          </button>
        </section>
      )}

      {current === "plan" && (
        <section className="onboard-step">
          <h1>Your plan</h1>
          {!plan && !error && <Spinner label="Building your plan" />}
          {error && <p className="form-error">{error}</p>}
          {plan && (
            <>
              <div className="plan-hero card">
                <div className="plan-kcal">{fmt(plan.kcal)}</div>
                <div className="muted">calories per day</div>
                <div className="plan-macros">
                  <span>
                    <i className="dot dot-protein" /> {plan.proteinG} g protein
                  </span>
                  <span>
                    <i className="dot dot-carbs" /> {plan.carbsG} g carbs
                  </span>
                  <span>
                    <i className="dot dot-fat" /> {plan.fatG} g fat
                  </span>
                </div>
              </div>
              <div className="card explain">
                <p>
                  You burn about <b>{fmt(plan.tdee)} kcal</b> a day ({fmt(plan.bmr)} at rest, plus activity).
                  {p.goal !== "maintain" && (
                    <>
                      {" "}
                      Eating {fmt(plan.kcal)} puts you on track for{" "}
                      <b>
                        {u === "imperial" ? `${Math.abs(Math.round((plan.impliedKgPerWeek / 0.4536) * 10) / 10)} lb` : `${Math.abs(plan.impliedKgPerWeek)} kg`}
                      </b>{" "}
                      {plan.impliedKgPerWeek < 0 ? "lost" : "gained"} per week
                      {p.goalWeightKg != null && plan.impliedKgPerWeek !== 0 && (
                        <>
                          , reaching your goal around{" "}
                          <b>
                            {longDate(
                              shiftDate(localDate(), Math.ceil(((p.goalWeightKg - p.weightKg) / plan.impliedKgPerWeek) * 7)),
                            )}
                          </b>
                        </>
                      )}
                      .
                    </>
                  )}
                </p>
                {plan.floorApplied && (
                  <p className="notice">
                    <Icon name="info" size={18} /> We kept your target at {fmt(plan.safeFloor)} kcal, our safe minimum for you. Going lower makes
                    it hard to get enough nutrients and keep muscle, so your pace is a little slower than you picked.
                  </p>
                )}
                <p className="fine">
                  Estimates use the Mifflin-St Jeor equation. They're a starting point, not medical advice. If you're pregnant, have a medical condition, or
                  have a history of disordered eating, talk to a professional first.
                </p>
              </div>
              <button className="btn btn-primary btn-block" onClick={finish} disabled={busy}>
                {busy ? "Saving…" : initial ? "Save plan" : "Start tracking"}
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}
