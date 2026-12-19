// Typed client for the Forkcast API.

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];

export interface Profile {
  sex: "female" | "male" | "unspecified";
  birthYear: number;
  heightCm: number;
  weightKg: number;
  activity: "sedentary" | "light" | "moderate" | "active" | "athlete";
  goal: "lose" | "maintain" | "gain";
  paceKgPerWeek: number;
  goalWeightKg: number | null;
  units: "metric" | "imperial";
  customKcal: number | null;
}

export interface Billing {
  pro: boolean;
  status: string | null;
  interval: string | null;
  periodEnd: string | null;
  trialEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialAvailable: boolean;
  hasCustomer: boolean;
}

export interface Me {
  id: number;
  email: string;
  name: string;
  profile: Profile | null;
  billing: Billing;
  scans: { used: number; limit: number | null; remaining: number | null };
}

export interface Targets {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
  waterMl: number;
  bmr: number;
  tdee: number;
  tdeeSource: "formula" | "adaptive";
  floorApplied: boolean;
  safeFloor: number;
  impliedKgPerWeek: number;
}

export interface Nutrients {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

export interface Entry extends Nutrients {
  id: number;
  date: string;
  meal: Meal;
  name: string;
  portion: string;
  grams: number | null;
  source: string;
}

export type NewEntry = Omit<Entry, "id">;

export interface Day {
  date: string;
  entries: Entry[];
  waterMl: number;
  targets: Targets | null;
  streak: number;
}

export interface Food {
  id: string;
  name: string;
  category: string;
  per100: Nutrients;
  serving: { label: string; grams: number };
  brand?: string;
  /** Barcode products without a listed serving use 100 g. */
  servingIsDefault?: boolean;
}

export interface RecentFood extends Nutrients {
  name: string;
  portion: string;
  grams: number | null;
  times: number;
}

export interface Favorite {
  id: number;
  name: string;
  items: (Nutrients & { name: string; portion?: string; grams?: number | null })[];
}

export interface AnalysisItem {
  name: string;
  portion: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  confidence: "high" | "medium" | "low";
}

export interface HiddenCheck {
  question: string;
  add_kcal: number;
  add_protein_g: number;
  add_carbs_g: number;
  add_fat_g: number;
  likely: boolean;
}

export interface Analysis {
  is_food: boolean;
  meal_name: string;
  items: AnalysisItem[];
  hidden_checks: HiddenCheck[];
  notes: string;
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

export interface ProgressData {
  weights: { date: string; kg: number; trend: number }[];
  days: DaySummary[];
  targets: Targets;
  pro: boolean;
  locked: boolean;
  adaptive?: {
    tdee: number | null;
    observedTdee: number | null;
    confidence: number;
    loggedDays: number;
    weighInSpanDays: number;
    avgIntake: number | null;
    weeklyChangeKg: number | null;
    reason: string;
  };
  forecast?: {
    currentTrendKg: number;
    dailyChangeKg: number;
    goalWeightKg: number | null;
    goalDate: string | null;
    daysToGoal: number | null;
    status: "on_track" | "wrong_direction" | "at_goal" | "no_goal" | "too_far";
    projection: { date: string; kg: number }[];
  };
  insights?: {
    daysLogged: number;
    avgKcal: number;
    avgProtein: number;
    avgFiber: number;
    daysOnTarget: number;
    proteinGoalDays: number;
    vsPreviousWeekKcal: number | null;
    highlights: string[];
  };
}

export interface AppConfig {
  aiEnabled: boolean;
  aiProvider: "claude" | "gemini" | null;
  aiStatus: "ready" | "unverified" | "key_rejected" | "missing_key";
  version: string;
  billingEnabled: boolean;
  freeDailyScans: number;
  prices: { monthly: string; yearly: string; trialDays: number };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-forkcast": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("You appear to be offline. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
  return data as T;
}

export const api = {
  config: () => request<AppConfig>("GET", "/api/config"),
  me: () => request<Me>("GET", "/api/me"),
  signup: (email: string, password: string, name: string) => request<Me>("POST", "/api/auth/signup", { email, password, name }),
  login: (email: string, password: string) => request<Me>("POST", "/api/auth/login", { email, password }),
  logout: () => request("POST", "/api/auth/logout"),
  saveProfile: (p: Profile) => request<Me>("PUT", "/api/profile", p),
  previewPlan: (p: Profile) => request<Targets>("POST", "/api/plan/preview", p),
  rename: (name: string) => request<Me>("PATCH", "/api/account", { name }),
  deleteAccount: (password: string) => request("POST", "/api/account/delete", { password }),
  day: (date: string) => request<Day>("GET", `/api/day/${date}`),
  addEntries: (entries: NewEntry[]) => request<Entry[]>("POST", "/api/entries", { entries }),
  updateEntry: (id: number, patch: Partial<NewEntry>) => request<Entry>("PATCH", `/api/entries/${id}`, patch),
  deleteEntry: (id: number) => request("DELETE", `/api/entries/${id}`),
  copyEntries: (from: string, to: string, meal?: Meal) => request<Entry[]>("POST", "/api/entries/copy", { from, to, meal }),
  recent: () => request<RecentFood[]>("GET", "/api/recent"),
  barcode: (code: string) => request<Food>("GET", `/api/barcode/${encodeURIComponent(code)}`),
  foods: (q: string) => request<Food[]>("GET", `/api/foods?q=${encodeURIComponent(q)}`),
  favorites: () => request<Favorite[]>("GET", "/api/favorites"),
  addFavorite: (name: string, items: Favorite["items"]) => request<Favorite>("POST", "/api/favorites", { name, items }),
  deleteFavorite: (id: number) => request("DELETE", `/api/favorites/${id}`),
  setWater: (date: string, ml: number) => request("PUT", `/api/water/${date}`, { ml }),
  setWeight: (date: string, kg: number) => request("PUT", `/api/weights/${date}`, { kg }),
  deleteWeight: (date: string) => request("DELETE", `/api/weights/${date}`),
  progress: (today: string) => request<ProgressData>("GET", `/api/progress?today=${today}`),
  analyze: (input: { image?: { mediaType: string; base64: string }; text?: string; analysisId?: string; correction?: string }) =>
    request<{ analysisId: string; result: Analysis; scans: Me["scans"] }>("POST", "/api/ai/analyze", input),
  checkout: (interval: "month" | "year") => request<{ url: string }>("POST", "/api/billing/checkout", { interval }),
  portal: () => request<{ url: string }>("POST", "/api/billing/portal"),
  syncBilling: () => request<Me>("POST", "/api/billing/sync"),
};
