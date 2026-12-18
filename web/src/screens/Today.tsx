import { useCallback, useEffect, useState } from "react";
import { api, MEALS, type Day, type Entry, type Meal } from "../api";
import { CalorieRing, Icon, MacroBar, ProBadge, Sheet, Spinner, useApp } from "../ui";
import { dateLabel, fmt, localDate, MEAL_LABEL, scaleNutrients, shiftDate, sumNutrients } from "../util";
import { AddFood } from "./AddFood";

const GLASS_ML = 250;

export function Today() {
  const { me, toast, openPaywall } = useApp();
  const [date, setDate] = useState(localDate());
  const [day, setDay] = useState<Day | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Meal | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const today = localDate();

  const load = useCallback(async () => {
    try {
      setError(null);
      setDay(await api.day(date));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [date]);

  useEffect(() => {
    setDay(null);
    load();
  }, [load]);

  if (error)
    return (
      <div className="center-screen">
        <p>{error}</p>
        <button className="btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  if (!day || !day.targets)
    return (
      <div className="center-screen">
        <Spinner />
      </div>
    );

  const t = day.targets;
  const total = sumNutrients(day.entries);
  const pro = me.billing.pro;

  async function setWater(ml: number) {
    const next = Math.max(0, Math.min(10000, ml));
    setDay((d) => (d ? { ...d, waterMl: next } : d));
    try {
      await api.setWater(date, next);
    } catch (e) {
      toast((e as Error).message, "error");
      load();
    }
  }

  async function copyYesterday(meal: Meal) {
    try {
      const created = await api.copyEntries(shiftDate(date, -1), date, meal);
      if (!created.length) toast(`Nothing logged for ${MEAL_LABEL[meal].toLowerCase()} yesterday.`);
      else toast(`Copied ${created.length} item${created.length > 1 ? "s" : ""} from yesterday.`);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <div className="screen today">
      <header className="day-head">
        <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}>
          <Icon name="chevronL" />
        </button>
        <div className="day-title">
          <h1>{dateLabel(date, today)}</h1>
          {day.streak > 0 && (
            <span className="streak" title="Days in a row with at least one meal logged">
              <Icon name="flame" size={14} /> {day.streak}-day streak
            </span>
          )}
        </div>
        <button className="icon-btn" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))} disabled={date >= today}>
          <Icon name="chevronR" />
        </button>
      </header>

      {me.billing.status === "trialing" && me.billing.trialEnd && (
        <div className="banner">
          <Icon name="sparkle" size={18} /> Pro trial ends {new Date(me.billing.trialEnd).toLocaleDateString(undefined, { month: "short", day: "numeric" })}.
          {" "}It simply ends unless you add a card in Settings.
        </div>
      )}
      {me.billing.status === "past_due" && <div className="banner warn">Your last payment didn't go through. Update your card in Settings to keep Pro.</div>}

      <section className="card hero-card">
        <CalorieRing eaten={total.kcal} target={t.kcal} />
        <div className="hero-stats">
          <div>
            <b>{fmt(t.kcal)}</b>
            <span>target</span>
          </div>
          <div>
            <b>{fmt(total.kcal)}</b>
            <span>eaten</span>
          </div>
          <div>
            <b>{t.tdeeSource === "adaptive" ? "Adaptive" : "Formula"}</b>
            <span>budget source</span>
          </div>
        </div>
        <div className="macros">
          <MacroBar label="Protein" value={total.protein} target={t.proteinG} unit="g" kind="protein" />
          <MacroBar label="Carbs" value={total.carbs} target={t.carbsG} unit="g" kind="carbs" />
          <MacroBar label="Fat" value={total.fat} target={t.fatG} unit="g" kind="fat" />
        </div>
        {pro ? (
          <div className="micros">
            <Micro label="Fiber" value={total.fiber} target={t.fiberG} unit="g" goal="min" />
            <Micro label="Sugar" value={total.sugar} target={t.sugarG} unit="g" goal="max" />
            <Micro label="Sodium" value={total.sodium} target={t.sodiumMg} unit="mg" goal="max" />
          </div>
        ) : (
          <button className="micros locked" onClick={() => openPaywall("Track fiber, sugar and sodium against your personal limits.")}>
            <Icon name="lock" size={16} /> Fiber, sugar and sodium <ProBadge />
          </button>
        )}
      </section>

      {me.scans.remaining != null && (
        <p className="quota">
          <Icon name="sparkle" size={16} />
          {me.scans.remaining > 0
            ? `${me.scans.remaining} of ${me.scans.limit} free AI scans left today`
            : "Free AI scans used for today. Search and quick add are always free."}
          {me.scans.remaining === 0 && (
            <button className="link" onClick={() => openPaywall("Unlimited AI scans, every day.")}>
              Go unlimited
            </button>
          )}
        </p>
      )}

      {MEALS.map((meal) => {
        const items = day.entries.filter((e) => e.meal === meal);
        const kcal = sumNutrients(items).kcal;
        return (
          <section className="card meal" key={meal} aria-labelledby={`meal-${meal}`}>
            <div className="meal-head">
              <h2 id={`meal-${meal}`}>{MEAL_LABEL[meal]}</h2>
              <span className="muted">{items.length ? `${fmt(kcal)} kcal` : ""}</span>
              <button className="btn btn-small" onClick={() => setAdding(meal)} aria-label={`Add to ${MEAL_LABEL[meal]}`}>
                <Icon name="plus" size={16} /> Add
              </button>
            </div>
            {items.length === 0 ? (
              <button className="link small" onClick={() => copyYesterday(meal)}>
                <Icon name="copy" size={14} /> Copy yesterday's {MEAL_LABEL[meal].toLowerCase()}
              </button>
            ) : (
              <ul className="entries">
                {items.map((e) => (
                  <li key={e.id}>
                    <button className="entry" onClick={() => setEditing(e)}>
                      <span className="entry-name">
                        {e.name}
                        <small>
                          {e.portion || (e.grams ? `${fmt(e.grams)} g` : "")}
                          {e.source.startsWith("ai") && (
                            <span className="ai-tag">
                              <Icon name="sparkle" size={12} /> AI
                            </span>
                          )}
                        </small>
                      </span>
                      <span className="entry-kcal">{fmt(e.kcal)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <section className="card water" aria-labelledby="water-h">
        <div className="water-info">
          <span className="water-icon">
            <Icon name="drop" />
          </span>
          <div>
            <h2 id="water-h">Water</h2>
            <span className="muted">
              {(day.waterMl / 1000).toFixed(2)} / {(t.waterMl / 1000).toFixed(1)} L
            </span>
          </div>
        </div>
        <div className="water-ctl">
          <button className="icon-btn ghost" aria-label="Remove a glass of water" onClick={() => setWater(day.waterMl - GLASS_ML)} disabled={day.waterMl <= 0}>
            <Icon name="minus" />
          </button>
          <button className="icon-btn filled" aria-label="Add a glass of water" onClick={() => setWater(day.waterMl + GLASS_ML)}>
            <Icon name="plus" />
          </button>
        </div>
        <div className="water-bar">
          <div style={{ width: `${Math.min(100, (day.waterMl / t.waterMl) * 100)}%` }} />
        </div>
      </section>

      <button className="fab" onClick={() => setAdding(guessMeal(date, today))} aria-label="Log food">
        <Icon name="plus" size={26} />
      </button>

      {adding && (
        <AddFood
          date={date}
          meal={adding}
          onClose={() => setAdding(null)}
          onLogged={() => {
            setAdding(null);
            load();
          }}
        />
      )}
      {editing && (
        <EditEntry
          entry={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function guessMeal(date: string, today: string): Meal {
  if (date !== today) return "snack";
  const h = new Date().getHours();
  return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 17 ? "snack" : h < 22 ? "dinner" : "snack";
}

function Micro({ label, value, target, unit, goal }: { label: string; value: number; target: number; unit: string; goal: "min" | "max" }) {
  const over = goal === "max" && value > target;
  const met = goal === "min" && value >= target;
  return (
    <div className={`micro ${over ? "over" : ""} ${met ? "met" : ""}`}>
      <span>{label}</span>
      <b>
        {fmt(value)}
        <small>
          /{fmt(target)} {unit}
        </small>
      </b>
      <em>{goal === "max" ? "limit" : "goal"}</em>
    </div>
  );
}

function EditEntry({ entry, onClose, onChanged }: { entry: Entry; onClose: () => void; onChanged: () => void }) {
  const { toast } = useApp();
  const [factor, setFactor] = useState(1);
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [name, setName] = useState(entry.name);
  const [busy, setBusy] = useState(false);
  const scaled = scaleNutrients(entry, factor);

  async function save() {
    setBusy(true);
    try {
      await api.updateEntry(entry.id, {
        ...scaled,
        name: name.trim() || entry.name,
        meal,
        grams: entry.grams != null ? Math.round(entry.grams * factor) : null,
        portion: factor === 1 ? entry.portion : `${factor}× ${entry.portion || "serving"}`.trim(),
      });
      toast("Saved.");
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteEntry(entry.id);
      toast(`Removed ${entry.name}.`);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  async function favorite() {
    try {
      await api.addFavorite(entry.name, [{ ...scaled, name: entry.name, portion: entry.portion, grams: entry.grams }]);
      toast("Saved to your meals.");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit food"
      footer={
        <div className="row gap">
          <button className="btn btn-danger" onClick={remove} disabled={busy}>
            <Icon name="trash" size={16} /> Delete
          </button>
          <button className="btn btn-primary grow" onClick={save} disabled={busy}>
            Save changes
          </button>
        </div>
      }
    >
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </label>
      <div className="field">
        <span>Portion {entry.portion && <small className="muted">(logged as {entry.portion})</small>}</span>
        <Stepper value={factor} onChange={setFactor} />
      </div>
      <div className="field">
        <span>Meal</span>
        <select value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
          {MEALS.map((m) => (
            <option key={m} value={m}>
              {MEAL_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <NutrientGrid n={scaled} />
      <button className="link" onClick={favorite}>
        <Icon name="star" size={16} /> Save to my meals
      </button>
    </Sheet>
  );
}

export function Stepper({ value, onChange, step = 0.25, min = 0.25, max = 20 }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <div className="stepper">
      <button type="button" className="icon-btn ghost" aria-label="Less" onClick={() => onChange(Math.max(min, Math.round((value - step) * 100) / 100))} disabled={value <= min}>
        <Icon name="minus" />
      </button>
      <output aria-live="polite">{value}×</output>
      <button type="button" className="icon-btn ghost" aria-label="More" onClick={() => onChange(Math.min(max, Math.round((value + step) * 100) / 100))}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

export function NutrientGrid({ n }: { n: { kcal: number; protein: number; carbs: number; fat: number; fiber?: number; sugar?: number; sodium?: number } }) {
  return (
    <dl className="nutrient-grid">
      <div className="kcal">
        <dt>Calories</dt>
        <dd>{fmt(n.kcal)}</dd>
      </div>
      <div>
        <dt>
          <i className="dot dot-protein" /> Protein
        </dt>
        <dd>{fmt(n.protein)} g</dd>
      </div>
      <div>
        <dt>
          <i className="dot dot-carbs" /> Carbs
        </dt>
        <dd>{fmt(n.carbs)} g</dd>
      </div>
      <div>
        <dt>
          <i className="dot dot-fat" /> Fat
        </dt>
        <dd>{fmt(n.fat)} g</dd>
      </div>
    </dl>
  );
}
