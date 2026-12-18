import type { Entry, Nutrients } from "./api";

export const KG_PER_LB = 0.45359237;

export function localDate(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

export function dateLabel(date: string, today = localDate()): string {
  if (date === today) return "Today";
  if (date === shiftDate(today, -1)) return "Yesterday";
  if (date === shiftDate(today, 1)) return "Tomorrow";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

export const fmt = (n: number) => Math.round(n).toLocaleString();
export const fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString();

export function sumNutrients(entries: Pick<Entry, keyof Nutrients>[]): Nutrients {
  return entries.reduce(
    (a, e) => ({
      kcal: a.kcal + e.kcal,
      protein: a.protein + e.protein,
      carbs: a.carbs + e.carbs,
      fat: a.fat + e.fat,
      fiber: a.fiber + e.fiber,
      sugar: a.sugar + e.sugar,
      sodium: a.sodium + e.sodium,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 },
  );
}

export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const r1 = (x: number) => Math.round(x * factor * 10) / 10;
  return {
    kcal: Math.round(n.kcal * factor),
    protein: r1(n.protein),
    carbs: r1(n.carbs),
    fat: r1(n.fat),
    fiber: r1(n.fiber),
    sugar: r1(n.sugar),
    sodium: Math.round(n.sodium * factor),
  };
}

// ---------- units ----------

export type Units = "metric" | "imperial";

export const weightUnit = (u: Units) => (u === "imperial" ? "lb" : "kg");
export const toDisplayWeight = (kg: number, u: Units) => (u === "imperial" ? Math.round((kg / KG_PER_LB) * 10) / 10 : Math.round(kg * 10) / 10);
export const fromDisplayWeight = (v: number, u: Units) => (u === "imperial" ? v * KG_PER_LB : v);
export const showWeight = (kg: number, u: Units) => `${toDisplayWeight(kg, u).toLocaleString()} ${weightUnit(u)}`;

export function cmToFtIn(cm: number): { ft: number; inch: number } {
  const totalIn = Math.round(cm / 2.54);
  return { ft: Math.floor(totalIn / 12), inch: totalIn % 12 };
}
export const ftInToCm = (ft: number, inch: number) => (ft * 12 + inch) * 2.54;

// ---------- images ----------

/** Downscale a photo on-device before upload: faster, cheaper, and nothing large leaves the phone. */
export async function prepareImage(file: File, maxSide = 1280): Promise<{ mediaType: "image/jpeg"; base64: string; previewUrl: string }> {
  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't process this photo.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return { mediaType: "image/jpeg", base64: dataUrl.split(",")[1], previewUrl: dataUrl };
}

async function loadBitmap(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file);
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error("That photo format isn't supported. Try a JPEG or PNG.");
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export const MEAL_LABEL: Record<string, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snacks" };

export function defaultMealForTime(d = new Date()): "breakfast" | "lunch" | "dinner" | "snack" {
  const h = d.getHours();
  if (h < 11) return "breakfast";
  if (h < 15) return "lunch";
  if (h < 17) return "snack";
  if (h < 22) return "dinner";
  return "snack";
}
