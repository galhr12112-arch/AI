import { useEffect, useRef, useState } from "react";
import { api, ApiError, MEALS, type Analysis, type Favorite, type Food, type Meal, type NewEntry, type RecentFood } from "../api";
import { Icon, Segmented, Sheet, Spinner, useApp } from "../ui";
import { fmt, MEAL_LABEL, prepareImage, scaleNutrients, sumNutrients } from "../util";
import { NutrientGrid, Stepper } from "./Today";
import { ScanReview } from "./ScanReview";
import { BarcodeScanner } from "./Barcode";

type Mode = "scan" | "describe" | "search" | "saved" | "quick";

export function AddFood({ date, meal: initialMeal, onClose, onLogged }: { date: string; meal: Meal; onClose: () => void; onLogged: () => void }) {
  const { me, config, toast, openPaywall, setMe } = useApp();
  const [mode, setMode] = useState<Mode>("scan");
  const [meal, setMeal] = useState<Meal>(initialMeal);
  const [review, setReview] = useState<{ analysis: Analysis; analysisId: string; image?: { mediaType: string; base64: string; previewUrl: string }; text?: string } | null>(null);

  const outOfScans = me.scans.remaining === 0;

  async function runAnalysis(input: { image?: { mediaType: string; base64: string; previewUrl: string }; text?: string }) {
    if (outOfScans) {
      openPaywall(`You've used today's ${config.freeDailyScans} free scans. Go unlimited, or log by search for free.`);
      return false;
    }
    try {
      const r = await api.analyze({ image: input.image && { mediaType: input.image.mediaType, base64: input.image.base64 }, text: input.text });
      setMe({ ...me, scans: r.scans });
      if (!r.result.is_food) {
        toast(r.result.notes || "We couldn't find food in that. Try another photo or describe it.", "error");
        return false;
      }
      setReview({ analysis: r.result, analysisId: r.analysisId, image: input.image, text: input.text });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "scan_limit") openPaywall(e.message);
      else toast((e as Error).message, "error");
      return false;
    }
  }

  async function log(entries: NewEntry[], message?: string) {
    try {
      await api.addEntries(entries);
      toast(message ?? `Logged to ${MEAL_LABEL[entries[0].meal].toLowerCase()}.`);
      onLogged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (review) {
    return (
      <ScanReview
        {...review}
        date={date}
        meal={meal}
        onMealChange={setMeal}
        onBack={() => setReview(null)}
        onClose={onClose}
        onLog={(entries) => log(entries, `Logged ${fmt(sumNutrients(entries).kcal)} kcal to ${MEAL_LABEL[entries[0].meal].toLowerCase()}.`)}
      />
    );
  }

  return (
    <Sheet open onClose={onClose} title={`Add to ${MEAL_LABEL[meal]}`} full>
      <div className="add-meal-pick">
        <select aria-label="Meal" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
          {MEALS.map((m) => (
            <option key={m} value={m}>
              {MEAL_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <div className="mode-tabs" role="tablist" aria-label="How to add food">
        {(
          [
            ["scan", "camera", "Scan"],
            ["describe", "text", "Describe"],
            ["search", "search", "Search"],
            ["saved", "star", "Saved"],
            ["quick", "bolt", "Quick"],
          ] as const
        ).map(([id, icon, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? "on" : ""} onClick={() => setMode(id)}>
            <Icon name={icon} size={20} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {mode === "scan" && <ScanTab date={date} meal={meal} outOfScans={outOfScans} onLog={log} onAnalyze={(image, text) => runAnalysis({ image, text })} />}
      {mode === "describe" && !config.aiEnabled && <AiOffNotice />}
      {mode === "describe" && config.aiEnabled && <DescribePane outOfScans={outOfScans} onAnalyze={(text) => runAnalysis({ text })} />}
      {mode === "search" && <SearchPane date={date} meal={meal} onLog={log} />}
      {mode === "saved" && <SavedPane date={date} meal={meal} onLog={log} />}
      {mode === "quick" && <QuickPane date={date} meal={meal} onLog={log} />}
    </Sheet>
  );
}

function AiOffNotice() {
  const { config } = useApp();
  const key = config.aiProvider === "claude" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY";
  return (
    <div className="notice" role="status">
      <Icon name="info" size={18} />
      <div>
        {config.aiStatus === "key_rejected" ? (
          <>
            <b>Meal photo scanning is off: the server's AI key was rejected.</b> The server owner needs to replace <code>{key}</code> with a valid key.
          </>
        ) : (
          <>
            <b>Meal photo scanning needs an AI key on the server.</b> The server owner adds a free <code>GEMINI_API_KEY</code> (from aistudio.google.com/apikey) in the
            host's environment settings, then redeploys.
          </>
        )}{" "}
        Barcode scanning, search and quick add work now.
      </div>
    </div>
  );
}

function ScanTab({
  date,
  meal,
  outOfScans,
  onLog,
  onAnalyze,
}: {
  date: string;
  meal: Meal;
  outOfScans: boolean;
  onLog: (e: NewEntry[]) => void;
  onAnalyze: (img: { mediaType: string; base64: string; previewUrl: string }, text?: string) => Promise<boolean>;
}) {
  const { config } = useApp();
  const [kind, setKind] = useState<"photo" | "barcode">(config.aiEnabled ? "photo" : "barcode");
  const [product, setProduct] = useState<Food | null>(null);
  if (product)
    return <PortionPicker food={product} date={date} meal={meal} source="barcode" backLabel="Scan another" onBack={() => setProduct(null)} onLog={onLog} />;
  return (
    <>
      <Segmented
        label="What to scan"
        value={kind}
        onChange={setKind}
        options={[
          { value: "photo", label: "Meal photo" },
          { value: "barcode", label: "Barcode" },
        ]}
      />
      {kind === "barcode" && <BarcodeScanner onFound={setProduct} />}
      {kind === "photo" && !config.aiEnabled && <AiOffNotice />}
      {kind === "photo" && config.aiEnabled && <ScanPane outOfScans={outOfScans} onAnalyze={onAnalyze} />}
    </>
  );
}

function ScanPane({ outOfScans, onAnalyze }: { outOfScans: boolean; onAnalyze: (img: { mediaType: string; base64: string; previewUrl: string }, text?: string) => Promise<boolean> }) {
  const { config } = useApp();
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<{ mediaType: string; base64: string; previewUrl: string } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setImage(await prepareImage(file));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function analyze() {
    if (!image) return;
    setBusy(true);
    await onAnalyze(image, note.trim() || undefined);
    setBusy(false);
  }

  return (
    <div className="pane">
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="camera-input" />
      <input ref={libRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="library-input" />
      {!image ? (
        <>
          <button className="scan-drop" onClick={() => camRef.current?.click()}>
            <span className="scan-icon">
              <Icon name="camera" size={32} />
            </span>
            <b>Take a photo of your meal</b>
            <span className="muted">Shoot from slightly above, with the whole plate in frame.</span>
          </button>
          <button className="btn btn-block" onClick={() => libRef.current?.click()}>
            Choose from library
          </button>
        </>
      ) : (
        <>
          <img className="scan-preview" src={image.previewUrl} alt="Your meal" />
          <label className="field">
            <span>Anything the photo can't show? (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. cooked in butter, I ate half" maxLength={300} />
          </label>
          <div className="row gap">
            <button className="btn" onClick={() => setImage(null)} disabled={busy}>
              Retake
            </button>
            <button className="btn btn-primary grow" onClick={analyze} disabled={busy}>
              {busy ? (
                <>
                  <Spinner label="Analyzing" /> Analyzing…
                </>
              ) : outOfScans ? (
                "Unlock unlimited scans"
              ) : (
                <>
                  <Icon name="sparkle" size={18} /> Analyze meal
                </>
              )}
            </button>
          </div>
        </>
      )}
      {error && <p className="form-error">{error}</p>}
      <p className="fine">
        {config.aiProvider === "gemini"
          ? "Photos are sent to Google Gemini for analysis. Forkcast never stores them."
          : "Photos are analyzed and then discarded. We never store them."}
      </p>
    </div>
  );
}

function DescribePane({ outOfScans, onAnalyze }: { outOfScans: boolean; onAnalyze: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="pane">
      <label className="field">
        <span>Describe what you ate</span>
        <textarea
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="2 scrambled eggs with butter, a slice of sourdough toast and a flat white"
          maxLength={500}
        />
      </label>
      <button
        className="btn btn-primary btn-block"
        disabled={busy || text.trim().length < 3}
        onClick={async () => {
          setBusy(true);
          await onAnalyze(text.trim());
          setBusy(false);
        }}
      >
        {busy ? "Estimating…" : outOfScans ? "Unlock unlimited scans" : "Estimate nutrition"}
      </button>
      <p className="fine">Quantities help: "a large bowl", "150 g", "two slices".</p>
    </div>
  );
}

function SearchPane({ date, meal, onLog }: { date: string; meal: Meal; onLog: (e: NewEntry[]) => void }) {
  const [q, setQ] = useState("");
  const [foods, setFoods] = useState<Food[] | null>(null);
  const [recent, setRecent] = useState<RecentFood[]>([]);
  const [picked, setPicked] = useState<Food | null>(null);

  useEffect(() => {
    api.recent().then(setRecent, () => setRecent([]));
  }, []);
  useEffect(() => {
    const id = setTimeout(() => api.foods(q).then(setFoods, () => setFoods([])), 150);
    return () => clearTimeout(id);
  }, [q]);

  if (picked) return <PortionPicker food={picked} date={date} meal={meal} onBack={() => setPicked(null)} onLog={onLog} />;

  const recentMatches = recent.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 5 : 8);

  return (
    <div className="pane">
      <label className="search-box">
        <Icon name="search" size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search foods" aria-label="Search foods" />
      </label>
      {recentMatches.length > 0 && (
        <>
          <h3 className="list-h">Recent</h3>
          <ul className="food-list">
            {recentMatches.map((r) => (
              <li key={`${r.name}-${r.kcal}`}>
                <button
                  onClick={() =>
                    onLog([{ date, meal, name: r.name, portion: r.portion, grams: r.grams, ...scaleNutrients(r, 1), source: "database" }])
                  }
                >
                  <span>
                    {r.name}
                    <small>{r.portion || (r.grams ? `${fmt(r.grams)} g` : "")}</small>
                  </span>
                  <span className="kcal-pill">
                    {fmt(r.kcal)} <Icon name="plus" size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="list-h">{q ? "Foods" : "Common foods"}</h3>
      {!foods ? (
        <Spinner />
      ) : foods.length === 0 ? (
        <p className="muted">No match. Try Describe or Quick add.</p>
      ) : (
        <ul className="food-list">
          {foods.map((f) => (
            <li key={f.id}>
              <button onClick={() => setPicked(f)}>
                <span>
                  {f.name}
                  <small>{f.serving.label}</small>
                </span>
                <span className="kcal-pill">{fmt((f.per100.kcal * f.serving.grams) / 100)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PortionPicker({
  food,
  date,
  meal,
  onBack,
  onLog,
  source = "database",
  backLabel = "Back to search",
}: {
  food: Food;
  date: string;
  meal: Meal;
  onBack: () => void;
  onLog: (e: NewEntry[]) => void;
  source?: "database" | "barcode";
  backLabel?: string;
}) {
  const [unit, setUnit] = useState<"serving" | "grams">("serving");
  const [servings, setServings] = useState(1);
  const [grams, setGrams] = useState(food.serving.grams);
  const g = unit === "serving" ? food.serving.grams * servings : grams;
  const n = scaleNutrients(food.per100, g / 100);
  const portion = unit === "serving" ? (servings === 1 ? food.serving.label : `${servings} × ${food.serving.label}`) : `${fmt(g)} g`;
  return (
    <div className="pane">
      <button className="link" onClick={onBack}>
        <Icon name="chevronL" size={16} /> {backLabel}
      </button>
      <h3 className="picked-name">{food.name}</h3>
      {food.brand && <p className="muted picked-brand">{food.brand}</p>}
      {food.servingIsDefault && <p className="fine">No serving size on file, so this starts at 100 g. Adjust to what you had.</p>}
      <Segmented
        label="Portion unit"
        value={unit}
        onChange={setUnit}
        options={[
          { value: "serving", label: "Servings" },
          { value: "grams", label: "Grams" },
        ]}
      />
      {unit === "serving" ? (
        <div className="field">
          <span>{food.serving.label}</span>
          <Stepper value={servings} onChange={setServings} step={0.5} min={0.5} />
        </div>
      ) : (
        <label className="field">
          <span>Grams</span>
          <input type="number" inputMode="decimal" min={1} max={5000} value={grams} onChange={(e) => setGrams(Math.max(0, Number(e.target.value)))} />
        </label>
      )}
      <NutrientGrid n={n} />
      <button
        className="btn btn-primary btn-block"
        disabled={g <= 0}
        onClick={() => onLog([{ date, meal, name: food.name, portion, grams: Math.round(g), ...n, source }])}
      >
        Add {fmt(n.kcal)} kcal
      </button>
    </div>
  );
}

function SavedPane({ date, meal, onLog }: { date: string; meal: Meal; onLog: (e: NewEntry[]) => void }) {
  const { toast } = useApp();
  const [favs, setFavs] = useState<Favorite[] | null>(null);
  useEffect(() => {
    api.favorites().then(setFavs, (e) => toast(e.message, "error"));
  }, [toast]);
  if (!favs) return <Spinner />;
  if (!favs.length)
    return (
      <div className="pane empty">
        <Icon name="star" size={28} />
        <p>
          <b>No saved meals yet</b>
        </p>
        <p className="muted">Save a meal after scanning it, or from any logged food, and re-log it here in one tap.</p>
      </div>
    );
  return (
    <div className="pane">
      <ul className="food-list">
        {favs.map((f) => {
          const total = sumNutrients(f.items.map((i) => ({ kcal: i.kcal, protein: i.protein ?? 0, carbs: i.carbs ?? 0, fat: i.fat ?? 0, fiber: i.fiber ?? 0, sugar: i.sugar ?? 0, sodium: i.sodium ?? 0 })));
          return (
            <li key={f.id} className="with-action">
              <button
                onClick={() =>
                  onLog(
                    f.items.map((i) => ({
                      date,
                      meal,
                      name: i.name,
                      portion: i.portion ?? "",
                      grams: i.grams ?? null,
                      kcal: i.kcal,
                      protein: i.protein ?? 0,
                      carbs: i.carbs ?? 0,
                      fat: i.fat ?? 0,
                      fiber: i.fiber ?? 0,
                      sugar: i.sugar ?? 0,
                      sodium: i.sodium ?? 0,
                      source: "favorite",
                    })),
                  )
                }
              >
                <span>
                  {f.name}
                  <small>
                    {f.items.length} item{f.items.length > 1 ? "s" : ""}
                  </small>
                </span>
                <span className="kcal-pill">
                  {fmt(total.kcal)} <Icon name="plus" size={14} />
                </span>
              </button>
              <button
                className="icon-btn ghost"
                aria-label={`Delete saved meal ${f.name}`}
                onClick={async () => {
                  await api.deleteFavorite(f.id);
                  setFavs(favs.filter((x) => x.id !== f.id));
                }}
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function QuickPane({ date, meal, onLog }: { date: string; meal: Meal; onLog: (e: NewEntry[]) => void }) {
  const [v, setV] = useState({ name: "", kcal: "", protein: "", carbs: "", fat: "" });
  const num = (s: string) => Math.max(0, Number(s) || 0);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form
      className="pane"
      onSubmit={(e) => {
        e.preventDefault();
        onLog([
          {
            date,
            meal,
            name: v.name.trim() || "Quick add",
            portion: "",
            grams: null,
            kcal: num(v.kcal),
            protein: num(v.protein),
            carbs: num(v.carbs),
            fat: num(v.fat),
            fiber: 0,
            sugar: 0,
            sodium: 0,
            source: "quick",
          },
        ]);
      }}
    >
      <label className="field">
        <span>Name</span>
        <input value={v.name} onChange={set("name")} placeholder="e.g. Office birthday cake" maxLength={120} />
      </label>
      <label className="field">
        <span>Calories</span>
        <input type="number" inputMode="numeric" required min={0} max={10000} value={v.kcal} onChange={set("kcal")} />
      </label>
      <div className="row gap">
        <label className="field">
          <span>Protein g</span>
          <input type="number" inputMode="decimal" min={0} value={v.protein} onChange={set("protein")} />
        </label>
        <label className="field">
          <span>Carbs g</span>
          <input type="number" inputMode="decimal" min={0} value={v.carbs} onChange={set("carbs")} />
        </label>
        <label className="field">
          <span>Fat g</span>
          <input type="number" inputMode="decimal" min={0} value={v.fat} onChange={set("fat")} />
        </label>
      </div>
      <button className="btn btn-primary btn-block" disabled={!v.kcal}>
        Add
      </button>
    </form>
  );
}
