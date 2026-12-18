// Deterministic stand-in for Claude used ONLY by automated tests, so the test
// suite can exercise the full scan -> review -> correct -> log flow offline.
import type { Analyzer, AnalyzeInput, AnalysisResult } from "../server/ai.js";
import { normalizeResult } from "../server/ai.js";

const BOWL: AnalysisResult = {
  is_food: true,
  meal_name: "Chicken rice bowl",
  items: [
    { name: "Grilled chicken breast", portion: "1 palm-sized piece", grams: 150, kcal: 248, protein_g: 46.5, carbs_g: 0, fat_g: 5.4, fiber_g: 0, sugar_g: 0, sodium_mg: 111, confidence: "high" },
    { name: "White rice", portion: "1 cup", grams: 160, kcal: 208, protein_g: 4.3, carbs_g: 45.1, fat_g: 0.5, fiber_g: 0.6, sugar_g: 0.1, sodium_mg: 2, confidence: "medium" },
    { name: "Broccoli", portion: "1/2 cup", grams: 80, kcal: 28, protein_g: 1.9, carbs_g: 5.8, fat_g: 0.3, fiber_g: 2.6, sugar_g: 1.1, sodium_mg: 33, confidence: "high" },
  ],
  hidden_checks: [
    { question: "Was the chicken cooked in oil or butter?", add_kcal: 120, add_protein_g: 0, add_carbs_g: 0, add_fat_g: 13.5, likely: true },
    { question: "Was there a sauce (teriyaki, soy glaze)?", add_kcal: 60, add_protein_g: 1, add_carbs_g: 13, add_fat_g: 0, likely: false },
  ],
  notes: "Assumed a standard 26 cm plate and about one cup of rice.",
};

export class FixtureAnalyzer implements Analyzer {
  async analyze(input: AnalyzeInput): Promise<AnalysisResult> {
    const text = `${input.text ?? ""} ${input.correction ?? ""}`.toLowerCase();
    if (text.includes("not food") || text.includes("keyboard")) {
      return normalizeResult({ is_food: false, meal_name: "", items: [], hidden_checks: [], notes: "No food found in this photo." });
    }
    const base: AnalysisResult = input.previous ? structuredClone(input.previous) : structuredClone(BOWL);
    if (input.correction && /no rice/.test(text)) base.items = base.items.filter((i) => !/rice/i.test(i.name));
    if (input.correction && /2 (chicken|breasts)/.test(text)) {
      base.items = base.items.map((i) => (/chicken/i.test(i.name) ? { ...i, grams: 300, kcal: 496, protein_g: 93, fat_g: 10.8, portion: "2 pieces" } : i));
    }
    if (!input.image && input.text && !input.previous) {
      base.meal_name = input.text.slice(0, 60);
      base.notes = "Estimated from your description.";
    }
    return normalizeResult(base);
  }
}
