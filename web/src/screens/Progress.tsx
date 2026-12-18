import { useCallback, useEffect, useState } from "react";
import { api, type ProgressData } from "../api";
import { CalorieBars, WeightChart } from "../charts";
import { Icon, ProBadge, Spinner, useApp } from "../ui";
import { fmt, fromDisplayWeight, localDate, longDate, shiftDate, shortDate, toDisplayWeight, weightUnit } from "../util";

export function Progress() {
  const { me, toast, openPaywall } = useApp();
  const units = me.profile!.units;
  const [data, setData] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weightInput, setWeightInput] = useState("");
  const [showTable, setShowTable] = useState(false);
  const today = localDate();

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api.progress(today));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [today]);

  useEffect(() => {
    load();
  }, [load, me.billing.pro]);

  async function logWeight(e: React.FormEvent) {
    e.preventDefault();
    const v = Number(weightInput);
    if (!v) return;
    try {
      await api.setWeight(today, fromDisplayWeight(v, units));
      setWeightInput("");
      toast("Weight logged.");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  if (error)
    return (
      <div className="center-screen">
        <p>{error}</p>
        <button className="btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="center-screen">
        <Spinner />
      </div>
    );

  const u = weightUnit(units);
  const w = data.weights;
  const recent = w.filter((p) => p.date >= shiftDate(today, -89));
  const last = w[w.length - 1];
  const monthAgo = w.find((p) => p.date >= shiftDate(today, -30));
  const change = last && monthAgo && last.date !== monthAgo.date ? last.trend - monthAgo.trend : null;
  const todayLogged = last?.date === today;

  // Fill every day of the last 14 so gaps are visible.
  const byDate = new Map(data.days.map((d) => [d.date, d.kcal]));
  const last14 = Array.from({ length: 14 }, (_, i) => {
    const d = shiftDate(today, i - 13);
    return { date: d, kcal: byDate.get(d) ?? 0 };
  });
  const loggedDays = last14.filter((d) => d.kcal > 0);
  const avg = loggedDays.length ? loggedDays.reduce((s, d) => s + d.kcal, 0) / loggedDays.length : 0;

  const f = data.forecast;
  const goal = me.profile!.goalWeightKg;

  return (
    <div className="screen progress">
      <header className="screen-head">
        <h1>Progress</h1>
      </header>

      <section className="card">
        <div className="card-head">
          <h2>Weight</h2>
          {last && (
            <span className="muted">
              Trend {toDisplayWeight(last.trend, units)} {u}
            </span>
          )}
        </div>
        {change != null && (
          <p className="stat-line">
            <b className={change < 0 ? "down" : change > 0 ? "up" : ""}>
              {change > 0 ? "+" : ""}
              {toDisplayWeight(change, units)} {u}
            </b>{" "}
            over the last 30 days (trend)
          </p>
        )}
        {recent.length > 0 ? (
          <WeightChart
            unit={u}
            points={recent.map((p) => ({ date: p.date, value: toDisplayWeight(p.kg, units), trend: toDisplayWeight(p.trend, units) }))}
            projection={f && f.status === "on_track" ? f.projection.map((p) => ({ date: p.date, value: toDisplayWeight(p.kg, units) })) : []}
            goal={goal != null ? toDisplayWeight(goal, units) : null}
          />
        ) : (
          <p className="muted">Log your weight to see your trend.</p>
        )}
        <form className="row gap weigh-form" onSubmit={logWeight}>
          <label className="suffix grow">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              placeholder={todayLogged ? `Today: ${toDisplayWeight(last.kg, units)}` : "Today's weight"}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              aria-label={`Today's weight in ${u}`}
            />
            <em>{u}</em>
          </label>
          <button className="btn btn-primary" disabled={!weightInput}>
            {todayLogged ? "Update" : "Log"}
          </button>
        </form>
        <p className="fine">Daily weight swings 1–2 {u} with water and salt. The trend line filters that noise out.</p>
        <button className="link small" onClick={() => setShowTable(!showTable)} aria-expanded={showTable}>
          {showTable ? "Hide" : "Show"} all weigh-ins
        </button>
        {showTable && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Weight</th>
                <th>Trend</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {[...w].reverse().map((p) => (
                <tr key={p.date}>
                  <td>{shortDate(p.date)}</td>
                  <td>
                    {toDisplayWeight(p.kg, units)} {u}
                  </td>
                  <td>{toDisplayWeight(p.trend, units)}</td>
                  <td>
                    <button
                      className="icon-btn ghost"
                      aria-label={`Delete weigh-in from ${shortDate(p.date)}`}
                      onClick={async () => {
                        await api.deleteWeight(p.date);
                        load();
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.locked ? (
        <section className="card locked-card">
          <div className="card-head">
            <h2>
              Your forecast <ProBadge />
            </h2>
          </div>
          <ul className="check-list">
            <li>
              <Icon name="check" size={18} /> The date you'll reach {goal != null ? `${toDisplayWeight(goal, units)} ${u}` : "your goal"}, updated daily
            </li>
            <li>
              <Icon name="check" size={18} /> Your real metabolism, learned from your logs and weigh-ins
            </li>
            <li>
              <Icon name="check" size={18} /> A calorie target that adapts when your body does
            </li>
            <li>
              <Icon name="check" size={18} /> Weekly insights on protein, fiber and your toughest days
            </li>
          </ul>
          <button className="btn btn-primary btn-block" onClick={() => openPaywall("See exactly when you'll reach your goal.")}>
            Unlock your forecast
          </button>
        </section>
      ) : (
        <>
          {f && (
            <section className="card forecast-card">
              <div className="card-head">
                <h2>Forecast</h2>
                <ProBadge />
              </div>
              {f.status === "on_track" && f.goalDate && (
                <>
                  <p className="forecast-big">{longDate(f.goalDate)}</p>
                  <p>
                    At your {fmt(data.targets.kcal)} kcal target you'll reach{" "}
                    <b>
                      {toDisplayWeight(f.goalWeightKg!, units)} {u}
                    </b>{" "}
                    in about {Math.round(f.daysToGoal! / 7)} weeks ({toDisplayWeight(Math.abs(f.dailyChangeKg * 7), units)} {u}/week).
                  </p>
                </>
              )}
              {f.status === "at_goal" && <p className="forecast-big">You're at your goal.</p>}
              {f.status === "no_goal" && <p>Set a goal weight in your plan to get a goal date.</p>}
              {f.status === "too_far" && <p>At this pace your goal is more than two years away. Consider adjusting your pace in Settings.</p>}
              {f.status === "wrong_direction" && <p>Your current target won't move you toward your goal. Update your plan in Settings.</p>}
            </section>
          )}

          {data.adaptive && (
            <section className="card">
              <div className="card-head">
                <h2>Your metabolism</h2>
                <span className="muted">{data.targets.tdeeSource === "adaptive" ? "Adaptive" : "Formula estimate"}</span>
              </div>
              <p className="stat-big">
                {fmt(data.targets.tdee)} <small>kcal/day burned</small>
              </p>
              <div className="confidence" aria-label={`Data confidence ${Math.round(data.adaptive.confidence * 100)}%`}>
                <div style={{ width: `${Math.max(4, data.adaptive.confidence * 100)}%` }} />
              </div>
              <p className="fine">
                {data.adaptive.tdee
                  ? `Learned from ${data.adaptive.loggedDays} logged days and weigh-ins across ${data.adaptive.weighInSpanDays} days (${Math.round(data.adaptive.confidence * 100)}% confidence). Your calorie target uses this number.`
                  : data.adaptive.reason}
              </p>
            </section>
          )}

          {data.insights && (
            <section className="card">
              <div className="card-head">
                <h2>This week</h2>
                <span className="muted">{data.insights.daysLogged}/7 days logged</span>
              </div>
              <div className="kpis">
                <div>
                  <b>{fmt(data.insights.avgKcal)}</b>
                  <span>avg kcal</span>
                </div>
                <div>
                  <b>{data.insights.daysOnTarget}</b>
                  <span>days on target</span>
                </div>
                <div>
                  <b>{fmt(data.insights.avgProtein)} g</b>
                  <span>avg protein</span>
                </div>
              </div>
              <ul className="insights">
                {data.insights.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Calories, last 14 days</h2>
          {loggedDays.length > 0 && <span className="muted">avg {fmt(avg)}</span>}
        </div>
        <CalorieBars days={last14} target={data.targets.kcal} />
      </section>
    </div>
  );
}
