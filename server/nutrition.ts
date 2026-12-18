// Pure nutrition math: plan targets, adaptive TDEE, forecasting, insights.
// No I/O here so everything is unit-testable.

export type Sex = "female" | "male" | "unspecified";
export type Activity = "sedentary" | "light" | "moderate" | "active" | "athlete";
export type Goal = "lose" | "maintain" | "gain";

export interface Profile {
  sex: Sex;
  birthYear: number;
  heightCm: number;
  weightKg: number; // weight at onboarding (latest weigh-in is used when available)
  activity: Activity;
  goal: Goal;
  paceKgPerWeek: number; // positive number; direction comes from goal
  goalWeightKg: number | null;
  units: "metric" | "imperial";
  customKcal: number | null; // user override of the computed target
}

export interface Targets {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number; // upper limit
  sodiumMg: number; // upper limit
  waterMl: number;
  bmr: number;
  tdee: number;
  tdeeSource: "formula" | "adaptive";
  /** Set when the requested pace would push intake below a safe floor. */
  floorApplied: boolean;
  safeFloor: number;
  /** Weekly change actually implied by the final target (kg, negative = loss). */
  impliedKgPerWeek: number;
}

export const KCAL_PER_KG = 7700;

export const ACTIVITY_FACTORS: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  athlete: 1.9,
};

const SEX_FLOOR: Record<Sex, number> = { female: 1200, male: 1500, unspecified: 1350 };

export function ageFromBirthYear(birthYear: number, now = new Date()): number {
  return now.getUTCFullYear() - birthYear;
}

/** Mifflin-St Jeor resting energy expenditure. */
export function bmr(p: Pick<Profile, "sex" | "birthYear" | "heightCm">, weightKg: number, now = new Date()): number {
  const age = ageFromBirthYear(p.birthYear, now);
  const base = 10 * weightKg + 6.25 * p.heightCm - 5 * age;
  const sexAdj = p.sex === "male" ? 5 : p.sex === "female" ? -161 : -78;
  return base + sexAdj;
}

export function formulaTdee(p: Profile, weightKg: number, now = new Date()): number {
  return bmr(p, weightKg, now) * ACTIVITY_FACTORS[p.activity];
}

/** Max sustainable pace: 1% of bodyweight per week for loss, 0.5 kg for gain. */
export function clampPace(goal: Goal, pace: number, weightKg: number): number {
  if (goal === "maintain") return 0;
  const max = goal === "lose" ? Math.min(1, weightKg * 0.01) : 0.5;
  return Math.max(0.1, Math.min(pace, max));
}

export function computeTargets(
  p: Profile,
  opts: { currentWeightKg?: number; adaptiveTdee?: number | null; now?: Date } = {},
): Targets {
  const weight = opts.currentWeightKg ?? p.weightKg;
  const now = opts.now ?? new Date();
  const restingKcal = bmr(p, weight, now);
  const fTdee = restingKcal * ACTIVITY_FACTORS[p.activity];
  const tdee = opts.adaptiveTdee ?? fTdee;
  const pace = clampPace(p.goal, p.paceKgPerWeek, weight);
  const dailyDelta = (pace * KCAL_PER_KG) / 7;
  let kcal = p.goal === "lose" ? tdee - dailyDelta : p.goal === "gain" ? tdee + dailyDelta : tdee;

  // Never prescribe below the larger of the sex-based floor and resting energy.
  const safeFloor = Math.round(Math.max(SEX_FLOOR[p.sex], restingKcal));
  let floorApplied = false;
  if (kcal < safeFloor) {
    kcal = safeFloor;
    floorApplied = true;
  }
  if (p.customKcal && p.customKcal > 0) {
    // Respect an explicit override, but still never below the absolute floor.
    kcal = Math.max(p.customKcal, SEX_FLOOR[p.sex]);
    floorApplied = p.customKcal < SEX_FLOOR[p.sex];
  }
  kcal = Math.round(kcal / 10) * 10;

  // Protein: 1.6–2.0 g/kg, using a reference weight capped at BMI 27 so
  // targets stay reasonable for people with larger bodies.
  const heightM = p.heightCm / 100;
  const refWeight = Math.min(weight, 27 * heightM * heightM);
  const proteinPerKg = p.goal === "lose" ? 1.8 : p.goal === "gain" ? 1.8 : 1.6;
  const proteinG = Math.round(refWeight * proteinPerKg);
  const fatG = Math.round((kcal * 0.28) / 9);
  const carbsG = Math.max(0, Math.round((kcal - proteinG * 4 - fatG * 9) / 4));

  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    fiberG: Math.round((kcal / 1000) * 14),
    sugarG: Math.round((kcal * 0.1) / 4),
    sodiumMg: 2300,
    waterMl: Math.round(Math.min(4000, Math.max(1800, weight * 33)) / 50) * 50,
    bmr: Math.round(restingKcal),
    tdee: Math.round(tdee),
    tdeeSource: opts.adaptiveTdee ? "adaptive" : "formula",
    floorApplied,
    safeFloor,
    impliedKgPerWeek: Math.round((((kcal - tdee) * 7) / KCAL_PER_KG) * 100) / 100,
  };
}

// ---------- dates ----------

export function parseDate(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day) / 86_400_000;
}

export function formatDate(dayNumber: number): string {
  return new Date(dayNumber * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return formatDate(parseDate(date) + n);
}

export function isValidDate(d: unknown): d is string {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return formatDate(parseDate(d)) === d;
}

// ---------- weight trend ----------

export interface WeightPoint {
  date: string;
  kg: number;
}

/** Exponentially smoothed weight trend (handles irregular weigh-in gaps). */
export function weightTrend(weights: WeightPoint[], alpha = 0.1): { date: string; kg: number; trend: number }[] {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const out: { date: string; kg: number; trend: number }[] = [];
  let trend: number | null = null;
  let lastDay: number | null = null;
  for (const w of sorted) {
    const day = parseDate(w.date);
    if (trend === null || lastDay === null) {
      trend = w.kg;
    } else {
      const gap = Math.max(1, day - lastDay);
      const a = 1 - Math.pow(1 - alpha, gap);
      trend = trend + a * (w.kg - trend);
    }
    lastDay = day;
    out.push({ date: w.date, kg: w.kg, trend: Math.round(trend * 100) / 100 });
  }
  return out;
}

function linearSlope(points: { x: number; y: number }[]): number {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

// ---------- adaptive TDEE ----------

export interface DayIntake {
  date: string;
  kcal: number;
}

export interface AdaptiveResult {
  tdee: number | null;
  observedTdee: number | null;
  confidence: number; // 0..1
  loggedDays: number;
  weighInSpanDays: number;
  avgIntake: number | null;
  weeklyChangeKg: number | null;
  reason: string;
}

/**
 * Estimates real-world energy expenditure from what you ate and how your
 * weight actually moved (energy balance), blended with the formula estimate
 * according to how much data we have.
 */
export function adaptiveTdee(
  intake: DayIntake[],
  weights: WeightPoint[],
  formula: number,
  today: string,
  windowDays = 28,
): AdaptiveResult {
  const start = addDays(today, -windowDays + 1);
  // Days with very little logged are probably incomplete; ignore them.
  const minPlausible = Math.max(800, formula * 0.4);
  const days = intake.filter((d) => d.date >= start && d.date <= today && d.kcal >= minPlausible);
  const ws = weights.filter((w) => w.date >= start && w.date <= today);
  const base: AdaptiveResult = {
    tdee: null,
    observedTdee: null,
    confidence: 0,
    loggedDays: days.length,
    weighInSpanDays: 0,
    avgIntake: days.length ? Math.round(days.reduce((s, d) => s + d.kcal, 0) / days.length) : null,
    weeklyChangeKg: null,
    reason: "",
  };
  if (ws.length >= 2) {
    const sorted = [...ws].sort((a, b) => a.date.localeCompare(b.date));
    base.weighInSpanDays = parseDate(sorted[sorted.length - 1].date) - parseDate(sorted[0].date);
  }
  if (days.length < 10) {
    return { ...base, reason: `Log food on ${10 - days.length} more day(s) to unlock your adaptive estimate.` };
  }
  if (ws.length < 3 || base.weighInSpanDays < 10) {
    return { ...base, reason: "Weigh in at least 3 times across 10+ days to unlock your adaptive estimate." };
  }
  const slopePerDay = linearSlope(ws.map((w) => ({ x: parseDate(w.date), y: w.kg })));
  const observed = (base.avgIntake as number) - slopePerDay * KCAL_PER_KG;
  const clampedObserved = Math.max(1000, Math.min(6000, observed));
  const confidence = Math.min(1, days.length / 21) * Math.min(1, base.weighInSpanDays / 21);
  const blended = formula * (1 - confidence) + clampedObserved * confidence;
  return {
    ...base,
    tdee: Math.round(blended),
    observedTdee: Math.round(clampedObserved),
    confidence: Math.round(confidence * 100) / 100,
    weeklyChangeKg: Math.round(slopePerDay * 7 * 100) / 100,
    reason: "Based on your logged intake and weight trend.",
  };
}

// ---------- forecast ----------

export interface Forecast {
  currentTrendKg: number;
  dailyChangeKg: number;
  goalWeightKg: number | null;
  goalDate: string | null;
  daysToGoal: number | null;
  status: "on_track" | "wrong_direction" | "at_goal" | "no_goal" | "too_far";
  projection: { date: string; kg: number }[];
}

export function forecast(opts: {
  trendKg: number;
  today: string;
  expectedIntake: number;
  tdee: number;
  goalWeightKg: number | null;
  horizonDays?: number;
}): Forecast {
  const daily = (opts.expectedIntake - opts.tdee) / KCAL_PER_KG;
  const gap = opts.goalWeightKg == null ? null : opts.goalWeightKg - opts.trendKg;
  let status: Forecast["status"];
  let days: number | null = null;
  if (gap == null) status = "no_goal";
  else if (Math.abs(gap) < 0.3) {
    status = "at_goal";
    days = 0;
  } else if (daily === 0 || Math.sign(gap) !== Math.sign(daily)) status = "wrong_direction";
  else {
    days = Math.ceil(gap / daily);
    status = days > 730 ? "too_far" : "on_track";
  }
  // Project far enough to show the goal being reached (weekly points).
  const horizon = opts.horizonDays ?? (status === "on_track" && days != null ? Math.max(28, days) : 90);
  const projection: { date: string; kg: number }[] = [];
  const at = (d: number) => ({ date: addDays(opts.today, d), kg: Math.round((opts.trendKg + daily * d) * 10) / 10 });
  for (let d = 0; d < horizon; d += 7) projection.push(at(d));
  projection.push(at(horizon));
  return {
    currentTrendKg: Math.round(opts.trendKg * 10) / 10,
    dailyChangeKg: Math.round(daily * 1000) / 1000,
    goalWeightKg: opts.goalWeightKg,
    goalDate: status === "on_track" || status === "at_goal" ? addDays(opts.today, days ?? 0) : null,
    daysToGoal: days,
    status,
    projection,
  };
}

// ---------- streaks & insights ----------

export function streak(loggedDates: Set<string>, today: string): number {
  let cursor = loggedDates.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (loggedDates.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export interface DaySummary {
  date: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  entries: number;
}

export interface WeeklyInsights {
  startDate: string;
  endDate: string;
  daysLogged: number;
  avgKcal: number;
  avgProtein: number;
  avgFiber: number;
  daysOnTarget: number; // within ±10% of kcal target
  proteinGoalDays: number;
  vsPreviousWeekKcal: number | null;
  highlights: string[];
}

export function weeklyInsights(days: DaySummary[], targets: Targets, today: string): WeeklyInsights {
  const start = addDays(today, -6);
  const prevStart = addDays(today, -13);
  const week = days.filter((d) => d.date >= start && d.date <= today && d.entries > 0);
  const prev = days.filter((d) => d.date >= prevStart && d.date < start && d.entries > 0);
  const avg = (arr: DaySummary[], k: keyof DaySummary) =>
    arr.length ? Math.round(arr.reduce((s, d) => s + (d[k] as number), 0) / arr.length) : 0;
  const avgKcal = avg(week, "kcal");
  const avgProtein = avg(week, "protein");
  const avgFiber = avg(week, "fiber");
  const daysOnTarget = week.filter((d) => Math.abs(d.kcal - targets.kcal) <= targets.kcal * 0.1).length;
  const proteinGoalDays = week.filter((d) => d.protein >= targets.proteinG * 0.9).length;
  const highlights: string[] = [];
  if (week.length === 0) {
    highlights.push("No meals logged in the last 7 days yet. Log one meal to get your first insight.");
  } else {
    if (week.length >= 6) highlights.push(`Logged ${week.length} of 7 days. That consistency matters more than any single meal.`);
    else highlights.push(`Logged ${week.length} of 7 days. Logging most days makes your estimates much more accurate.`);
    if (proteinGoalDays >= 5) highlights.push(`Hit your protein goal on ${proteinGoalDays} days. Great for keeping muscle.`);
    else if (avgProtein < targets.proteinG * 0.8)
      highlights.push(`Protein averaged ${avgProtein} g against a goal of ${targets.proteinG} g. Adding a protein source at breakfast is the easiest win.`);
    if (avgFiber && avgFiber < targets.fiberG * 0.7)
      highlights.push(`Fiber averaged ${avgFiber} g (goal ${targets.fiberG} g). Beans, berries and oats help you feel full on fewer calories.`);
    const over = week.filter((d) => d.kcal > targets.kcal * 1.15);
    if (over.length) {
      const dow = over.map((d) => new Date(parseDate(d.date) * 86_400_000).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }));
      highlights.push(`Went over target by more than 15% on ${[...new Set(dow)].join(", ")}. Planning for those days ahead of time helps.`);
    }
  }
  return {
    startDate: start,
    endDate: today,
    daysLogged: week.length,
    avgKcal,
    avgProtein,
    avgFiber,
    daysOnTarget,
    proteinGoalDays,
    vsPreviousWeekKcal: prev.length && week.length ? avgKcal - avg(prev, "kcal") : null,
    highlights,
  };
}
