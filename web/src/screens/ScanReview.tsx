import { useMemo, useState } from "react";
import { api, MEALS, type Analysis, type AnalysisItem, type Meal, type NewEntry } from "../api";
import { Icon, Sheet, Spinner, useApp } from "../ui";
import { fmt, MEAL_LABEL } from "../util";

interface Props {
  analysis: Analysis;
  analysisId: string;
  image?: { mediaType: string; base64: string; previewUrl: string };
  text?: string;
  date: string;
  meal: Meal;
  onMealChange: (m: Meal) => void;
  onBack: () => void;
  onClose: () => void;
  onLog: (entries: NewEntry[]) => void;
}

interface Row {
  item: AnalysisItem;
  grams: number;
  on: boolean;
}

const toRows = (a: Analysis): Row[] => a.items.map((item) => ({ item, grams: item.grams, on: true }));

/** Scales an AI item to a new gram amount (all nutrients proportional). */
function scaled(row: Row) {
  const f = row.item.grams > 0 ? row.grams / row.item.grams : 1;
  const r1 = (x: number) => Math.round(x * f * 10) / 10;
  return {
    kcal: Math.round(row.item.kcal * f),
    protein: r1(row.item.protein_g),
    carbs: r1(row.item.carbs_g),
    fat: r1(row.item.fat_g),
    fiber: r1(row.item.fiber_g),
    sugar: r1(row.item.sugar_g),
    sodium: Math.round(row.item.sodium_mg * f),
  };
}

export function ScanReview(props: Props) {
  const { toast } = useApp();
  const [analysis, setAnalysis] = useState(props.analysis);
  const [rows, setRows] = useState<Row[]>(() => toRows(props.analysis));
  const [checks, setChecks] = useState<boolean[]>(() => props.analysis.hidden_checks.map((h) => h.likely));
  const [correction, setCorrection] = useState("");
  const [fixing, setFixing] = useState(false);
  const [saveFav, setSaveFav] = useState(false);
  const [busy, setBusy] = useState(false);

  const totals = useMemo(() => {
    const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    rows.filter((r) => r.on).forEach((r) => {
      const s = scaled(r);
      t.kcal += s.kcal;
      t.protein += s.protein;
      t.carbs += s.carbs;
      t.fat += s.fat;
    });
    analysis.hidden_checks.forEach((h, i) => {
      if (!checks[i]) return;
      t.kcal += h.add_kcal;
      t.protein += h.add_protein_g;
      t.carbs += h.add_carbs_g;
      t.fat += h.add_fat_g;
    });
    return t;
  }, [rows, checks, analysis]);

  async function applyCorrection() {
    if (!correction.trim()) return;
    setFixing(true);
    try {
      const r = await api.analyze({
        image: props.image && { mediaType: props.image.mediaType, base64: props.image.base64 },
        text: props.text,
        analysisId: props.analysisId,
        correction: correction.trim(),
      });
      setAnalysis(r.result);
      setRows(toRows(r.result));
      setChecks(r.result.hidden_checks.map((h) => h.likely));
      setCorrection("");
      toast("Estimate updated.");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setFixing(false);
    }
  }

  async function logIt() {
    const source = props.image ? "ai_photo" : "ai_text";
    const entries: NewEntry[] = rows
      .filter((r) => r.on && r.grams > 0)
      .map((r) => ({
        date: props.date,
        meal: props.meal,
        name: r.item.name,
        portion: r.grams === r.item.grams ? r.item.portion : `${fmt(r.grams)} g`,
        grams: Math.round(r.grams),
        ...scaled(r),
        source,
      }));
    const extras = analysis.hidden_checks.filter((_, i) => checks[i]);
    if (extras.length) {
      entries.push({
        date: props.date,
        meal: props.meal,
        name: "Hidden extras",
        portion: extras.map((h) => h.question.replace(/\?$/, "")).join("; ").slice(0, 120),
        grams: null,
        kcal: extras.reduce((s, h) => s + h.add_kcal, 0),
        protein: extras.reduce((s, h) => s + h.add_protein_g, 0),
        carbs: extras.reduce((s, h) => s + h.add_carbs_g, 0),
        fat: extras.reduce((s, h) => s + h.add_fat_g, 0),
        fiber: 0,
        sugar: 0,
        sodium: 0,
        source,
      });
    }
    if (!entries.length) {
      toast("Turn on at least one item to log.", "error");
      return;
    }
    setBusy(true);
    if (saveFav) {
      try {
        await api.addFavorite(
          analysis.meal_name || "Saved meal",
          entries.map(({ name, portion, grams, kcal, protein, carbs, fat, fiber, sugar, sodium }) => ({ name, portion, grams, kcal, protein, carbs, fat, fiber, sugar, sodium })),
        );
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }
    props.onLog(entries);
  }

  return (
    <Sheet
      open
      full
      onClose={props.onClose}
      title="Review your meal"
      footer={
        <button className="btn btn-primary btn-block" onClick={logIt} disabled={busy || fixing}>
          Log {fmt(totals.kcal)} kcal to {MEAL_LABEL[props.meal].toLowerCase()}
        </button>
      }
    >
      <div className="review-top">
        {props.image && <img src={props.image.previewUrl} alt="" className="review-thumb" />}
        <div>
          <h3>{analysis.meal_name || "Your meal"}</h3>
          <div className="review-total">
            <b>{fmt(totals.kcal)}</b> kcal
          </div>
          <div className="review-macros">
            <span>
              <i className="dot dot-protein" />P {fmt(totals.protein)} g
            </span>
            <span>
              <i className="dot dot-carbs" />C {fmt(totals.carbs)} g
            </span>
            <span>
              <i className="dot dot-fat" />F {fmt(totals.fat)} g
            </span>
          </div>
        </div>
      </div>

      {analysis.notes && (
        <p className="ai-note">
          <Icon name="sparkle" size={16} /> {analysis.notes}
        </p>
      )}

      <h3 className="list-h">Items · adjust any portion</h3>
      <ul className="review-items">
        {rows.map((r, i) => {
          const s = scaled(r);
          const max = Math.max(50, Math.round(r.item.grams * 3));
          return (
            <li key={i} className={r.on ? "" : "off"}>
              <div className="ri-head">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.on}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))}
                    aria-label={`Include ${r.item.name}`}
                  />
                  <span>
                    <b>{r.item.name}</b>
                    <small>
                      {r.item.portion}
                      {r.item.confidence !== "high" && <em className={`conf conf-${r.item.confidence}`}>{r.item.confidence === "low" ? "Low confidence" : "Check portion"}</em>}
                    </small>
                  </span>
                </label>
                <span className="ri-kcal">{fmt(s.kcal)}</span>
              </div>
              {r.on && (
                <div className="ri-slider">
                  <input
                    type="range"
                    min={0}
                    max={max}
                    step={5}
                    value={r.grams}
                    aria-label={`${r.item.name} grams`}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, grams: Number(e.target.value) } : x)))}
                  />
                  <span className="ri-grams">{fmt(r.grams)} g</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {analysis.hidden_checks.length > 0 && (
        <>
          <h3 className="list-h">Things a camera can't see</h3>
          <ul className="hidden-checks">
            {analysis.hidden_checks.map((h, i) => (
              <li key={i}>
                <span>{h.question}</span>
                <div className="yn" role="radiogroup" aria-label={h.question}>
                  <button role="radio" aria-checked={checks[i]} className={checks[i] ? "on" : ""} onClick={() => setChecks(checks.map((c, j) => (j === i ? true : c)))}>
                    Yes +{fmt(h.add_kcal)}
                  </button>
                  <button role="radio" aria-checked={!checks[i]} className={!checks[i] ? "on" : ""} onClick={() => setChecks(checks.map((c, j) => (j === i ? false : c)))}>
                    No
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="fix-box">
        <label className="field">
          <span>Something off? Tell us in plain words. It's free.</span>
          <div className="row gap">
            <input
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
              placeholder='e.g. "no rice, and the chicken was two pieces"'
              maxLength={300}
              onKeyDown={(e) => e.key === "Enter" && applyCorrection()}
            />
            <button className="btn" onClick={applyCorrection} disabled={fixing || !correction.trim()}>
              {fixing ? <Spinner label="Updating" /> : "Fix"}
            </button>
          </div>
        </label>
      </div>

      <div className="row gap wrap review-opts">
        <select aria-label="Meal" value={props.meal} onChange={(e) => props.onMealChange(e.target.value as Meal)}>
          {MEALS.map((m) => (
            <option key={m} value={m}>
              {MEAL_LABEL[m]}
            </option>
          ))}
        </select>
        <label className="check inline">
          <input type="checkbox" checked={saveFav} onChange={(e) => setSaveFav(e.target.checked)} /> Save to my meals
        </label>
        <button className="link" onClick={props.onBack}>
          Start over
        </button>
      </div>
      <p className="fine">AI estimates can be off by 10–20%. Adjusting portions makes the biggest difference.</p>
    </Sheet>
  );
}
