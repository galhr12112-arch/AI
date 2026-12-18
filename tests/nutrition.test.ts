import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adaptiveTdee,
  addDays,
  bmr,
  clampPace,
  computeTargets,
  forecast,
  isValidDate,
  streak,
  weeklyInsights,
  weightTrend,
  type Profile,
} from "../server/nutrition.js";
import { searchFoods, scaleFood, FOODS } from "../server/foods.js";
import { normalizeResult, buildUserContent } from "../server/ai.js";

const NOW = new Date("2026-06-01T12:00:00Z");
const base: Profile = {
  sex: "male",
  birthYear: 1996,
  heightCm: 180,
  weightKg: 80,
  activity: "moderate",
  goal: "lose",
  paceKgPerWeek: 0.5,
  goalWeightKg: 75,
  units: "metric",
  customKcal: null,
};

test("Mifflin-St Jeor BMR matches the published formula", () => {
  // 10*80 + 6.25*180 - 5*30 + 5 = 1780
  assert.equal(bmr(base, 80, NOW), 1780);
  assert.equal(bmr({ ...base, sex: "female" }, 80, NOW), 1780 - 166);
});

test("targets: deficit, macros add up to calories", () => {
  const t = computeTargets(base, { now: NOW });
  assert.equal(t.tdee, Math.round(1780 * 1.55));
  assert.equal(t.kcal, Math.round((1780 * 1.55 - 550) / 10) * 10);
  assert.equal(t.floorApplied, false);
  const macroKcal = t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9;
  assert.ok(Math.abs(macroKcal - t.kcal) < 15, `macros ${macroKcal} vs ${t.kcal}`);
  assert.ok(t.impliedKgPerWeek < -0.45 && t.impliedKgPerWeek > -0.55);
});

test("targets: never below a safe floor, even for aggressive goals", () => {
  const small: Profile = { ...base, sex: "female", heightCm: 152, weightKg: 50, birthYear: 1960, activity: "sedentary", paceKgPerWeek: 1 };
  const t = computeTargets(small, { now: NOW });
  assert.ok(t.kcal >= 1200, `got ${t.kcal}`);
  assert.ok(t.kcal >= t.bmr - 10);
  assert.equal(t.floorApplied, true);
  // A custom override below the floor is lifted to the floor.
  const custom = computeTargets({ ...small, customKcal: 900 }, { now: NOW });
  assert.equal(custom.kcal, 1200);
  assert.equal(custom.floorApplied, true);
});

test("pace is clamped to 1% bodyweight per week", () => {
  assert.equal(clampPace("lose", 1.5, 60), 0.6);
  assert.equal(clampPace("gain", 1, 60), 0.5);
  assert.equal(clampPace("maintain", 1, 60), 0);
});

test("dates", () => {
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.ok(isValidDate("2026-02-28"));
  assert.ok(!isValidDate("2026-02-30"));
  assert.ok(!isValidDate("x"));
});

test("weight trend smooths noise", () => {
  const t = weightTrend([
    { date: "2026-01-01", kg: 80 },
    { date: "2026-01-02", kg: 82 },
    { date: "2026-01-03", kg: 80 },
  ]);
  assert.equal(t[0].trend, 80);
  assert.ok(t[1].trend > 80 && t[1].trend < 80.5);
});

test("adaptive TDEE recovers true expenditure from intake and weight change", () => {
  // Eats 2000/day and loses 0.5 kg/week -> true TDEE = 2000 + 550 = 2550.
  const today = "2026-03-28";
  const intake = Array.from({ length: 28 }, (_, i) => ({ date: addDays(today, -i), kcal: 2000 }));
  const weights = Array.from({ length: 28 }, (_, i) => ({ date: addDays(today, -27 + i), kg: 80 - (0.5 / 7) * i }));
  const r = adaptiveTdee(intake, weights, 2300, today);
  assert.equal(r.observedTdee, 2550);
  assert.equal(r.confidence, 1);
  assert.equal(r.tdee, 2550);
  assert.equal(r.weeklyChangeKg, -0.5);
});

test("adaptive TDEE needs enough data and ignores incomplete days", () => {
  const today = "2026-03-28";
  const intake = Array.from({ length: 28 }, (_, i) => ({ date: addDays(today, -i), kcal: i % 2 ? 300 : 2000 }));
  const r = adaptiveTdee(intake, [{ date: today, kg: 80 }], 2300, today);
  assert.equal(r.tdee, null);
  assert.equal(r.loggedDays, 14);
  assert.match(r.reason, /Weigh in/);
});

test("forecast: on track, wrong direction, at goal", () => {
  const f = forecast({ trendKg: 80, today: "2026-01-01", expectedIntake: 2000, tdee: 2550, goalWeightKg: 75 });
  assert.equal(f.status, "on_track");
  assert.equal(f.daysToGoal, Math.ceil(-5 / (-550 / 7700)));
  assert.equal(f.goalDate, addDays("2026-01-01", f.daysToGoal!));
  const end = f.projection[f.projection.length - 1];
  assert.equal(end.date, f.goalDate, "projection reaches the goal date");
  assert.ok(Math.abs(end.kg - 75) < 0.2);
  assert.equal(forecast({ trendKg: 80, today: "2026-01-01", expectedIntake: 2800, tdee: 2550, goalWeightKg: 75 }).status, "wrong_direction");
  assert.equal(forecast({ trendKg: 75.1, today: "2026-01-01", expectedIntake: 2000, tdee: 2550, goalWeightKg: 75 }).status, "at_goal");
});

test("streak counts back from today or yesterday", () => {
  const s = new Set(["2026-01-03", "2026-01-02", "2026-01-01"]);
  assert.equal(streak(s, "2026-01-03"), 3);
  assert.equal(streak(s, "2026-01-04"), 3);
  assert.equal(streak(s, "2026-01-05"), 0);
});

test("weekly insights", () => {
  const t = computeTargets(base, { now: NOW });
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: addDays("2026-01-07", -i),
    kcal: t.kcal,
    protein: t.proteinG,
    carbs: 200,
    fat: 60,
    fiber: 10,
    entries: 3,
  }));
  const w = weeklyInsights(days, t, "2026-01-07");
  assert.equal(w.daysLogged, 7);
  assert.equal(w.daysOnTarget, 7);
  assert.equal(w.proteinGoalDays, 7);
  assert.ok(w.highlights.some((h) => h.includes("Fiber")));
});

test("food search and scaling", () => {
  assert.equal(searchFoods("banana")[0].name, "Banana");
  assert.ok(searchFoods("chicken").length >= 3);
  assert.equal(searchFoods("zzzz").length, 0);
  const egg = FOODS.find((f) => f.name.startsWith("Egg, whole"))!;
  assert.equal(scaleFood(egg, 100).kcal, 155);
  assert.equal(scaleFood(egg, 50).kcal, 78);
  // Every food's macros should roughly agree with its calories (alcohol excepted).
  for (const f of FOODS) {
    if (/beer|wine/i.test(f.name)) continue;
    const p = f.per100;
    const est = p.protein * 4 + p.carbs * 4 + p.fat * 9;
    assert.ok(Math.abs(est - p.kcal) <= Math.max(25, p.kcal * 0.15), `${f.name}: ${est} vs ${p.kcal}`);
  }
});

test("AI result validation rejects malformed output and rounds values", () => {
  assert.throws(() => normalizeResult({ is_food: true }));
  assert.throws(() =>
    normalizeResult({ is_food: true, meal_name: "x", items: [{ name: "a", portion: "", grams: -5, kcal: 1, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0, confidence: "high" }], hidden_checks: [], notes: "" }),
  );
  const r = normalizeResult({
    is_food: true,
    meal_name: "x",
    items: [{ name: "a", portion: "", grams: 10.6, kcal: 99.6, protein_g: 1.234, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 3.3, confidence: "high" }],
    hidden_checks: [],
    notes: "",
  });
  assert.equal(r.items[0].grams, 11);
  assert.equal(r.items[0].kcal, 100);
  assert.equal(r.items[0].protein_g, 1.2);
});

test("AI request content puts the image before the text and includes corrections", () => {
  const c = buildUserContent({ image: { mediaType: "image/jpeg", base64: "abc" }, correction: "no rice", previous: { is_food: true, meal_name: "m", items: [], hidden_checks: [], notes: "" } });
  assert.equal(c[0].type, "image");
  assert.equal(c[1].type, "text");
  assert.match((c[1] as { text: string }).text, /no rice/);
});
