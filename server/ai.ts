import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

// ---------- result schema ----------

const num = z.number().finite();

export const AnalysisItem = z.object({
  name: z.string().min(1).max(120),
  portion: z.string().max(120),
  grams: num.min(0).max(5000),
  kcal: num.min(0).max(10000),
  protein_g: num.min(0).max(1000),
  carbs_g: num.min(0).max(1000),
  fat_g: num.min(0).max(1000),
  fiber_g: num.min(0).max(500),
  sugar_g: num.min(0).max(1000),
  sodium_mg: num.min(0).max(50000),
  confidence: z.enum(["high", "medium", "low"]),
});

export const HiddenCheck = z.object({
  question: z.string().min(1).max(200),
  add_kcal: num.min(0).max(3000),
  add_protein_g: num.min(0).max(200),
  add_carbs_g: num.min(0).max(500),
  add_fat_g: num.min(0).max(300),
  likely: z.boolean(),
});

export const AnalysisResult = z.object({
  is_food: z.boolean(),
  meal_name: z.string().max(120),
  items: z.array(AnalysisItem).max(20),
  hidden_checks: z.array(HiddenCheck).max(5),
  notes: z.string().max(600),
});

export type AnalysisResult = z.infer<typeof AnalysisResult>;

// JSON Schema sent to the API as the structured output format.
const itemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "portion", "grams", "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sodium_mg", "confidence"],
  properties: {
    name: { type: "string", description: "Short food name, e.g. 'Grilled chicken breast'" },
    portion: { type: "string", description: "Human portion, e.g. '1 breast' or '1 cup'" },
    grams: { type: "number", description: "Estimated edible weight in grams" },
    kcal: { type: "number" },
    protein_g: { type: "number" },
    carbs_g: { type: "number" },
    fat_g: { type: "number" },
    fiber_g: { type: "number" },
    sugar_g: { type: "number" },
    sodium_mg: { type: "number" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
};

export const RESULT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_food", "meal_name", "items", "hidden_checks", "notes"],
  properties: {
    is_food: { type: "boolean", description: "false if the input contains no identifiable food or drink" },
    meal_name: { type: "string", description: "Short name for the whole meal" },
    items: { type: "array", items: itemSchema },
    hidden_checks: {
      type: "array",
      description: "Calorie sources that are often invisible (cooking oil, butter, dressing, sugar in drinks). Not included in items.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "add_kcal", "add_protein_g", "add_carbs_g", "add_fat_g", "likely"],
        properties: {
          question: { type: "string", description: "Yes/no question for the user, e.g. 'Was it cooked in oil or butter?'" },
          add_kcal: { type: "number" },
          add_protein_g: { type: "number" },
          add_carbs_g: { type: "number" },
          add_fat_g: { type: "number" },
          likely: { type: "boolean", description: "true if this is probably present" },
        },
      },
    },
    notes: { type: "string", description: "One or two sentences on assumptions made, written to the user" },
  },
} as const;

export const SYSTEM_PROMPT = `You are the nutrition estimation engine inside Forkcast, a food tracking app.
You receive a meal photo and/or a text description and return a structured nutrition estimate.

How to estimate:
- Split the meal into its separate visible components (e.g. rice, chicken, sauce, side salad), one item each. Combine only trivial garnishes.
- Estimate each component's edible weight in grams using visual scale cues: standard dinner plates are about 26 cm across, forks about 19 cm, a closed fist is about 1 cup, a palm-sized piece of meat is about 100 g. Packaged foods: use the package size when visible.
- Base the per-gram values on standard reference data (USDA FoodData Central style). Be realistic for restaurant portions, which are usually larger than home portions.
- Make sure kcal is consistent with macros (about 4 kcal/g protein and carbs, 9 kcal/g fat), within 10%.
- Set confidence to "low" for components that are partly hidden, ambiguous, or whose portion is hard to judge.
- Fats and sugars that cannot be seen (cooking oil, butter, dressings, sugar or syrup in drinks) go in hidden_checks as yes/no questions with their added nutrition, NOT in items. Mark likely=true when the dish is normally prepared that way. Use at most 3 hidden checks, and only ones that change the total by 40 kcal or more.
- If the user gives a description or correction, it overrides what you see: follow their stated quantities and ingredients exactly.
- If there is no food or drink, return is_food=false with empty items.
- notes: one or two plain sentences to the user stating the key assumptions (e.g. portion sizes). No medical advice.`;

export interface AnalyzeInput {
  image?: { mediaType: "image/jpeg" | "image/png" | "image/webp"; base64: string };
  text?: string;
  /** Previous result, when the user is correcting an earlier estimate. */
  previous?: AnalysisResult;
  correction?: string;
}

export interface Analyzer {
  analyze(input: AnalyzeInput): Promise<AnalysisResult>;
}

export class AnalysisError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly userMessage: string,
  ) {
    super(message);
  }
}

export function buildUserContent(input: AnalyzeInput): Anthropic.Beta.Messages.BetaContentBlockParam[] {
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  if (input.image) {
    content.push({ type: "image", source: { type: "base64", media_type: input.image.mediaType, data: input.image.base64 } });
  }
  const parts: string[] = [];
  if (input.text) parts.push(`User's description of the meal: ${input.text}`);
  if (input.previous) parts.push(`Your previous estimate was:\n${JSON.stringify(input.previous)}`);
  if (input.correction) parts.push(`The user corrected it: "${input.correction}". Return the full updated estimate.`);
  if (!parts.length) parts.push("Estimate the nutrition of this meal.");
  content.push({ type: "text", text: parts.join("\n\n") });
  return content;
}

/** Validates and normalizes a model result; recomputes nothing the user sees as authoritative. */
export function normalizeResult(raw: unknown): AnalysisResult {
  const parsed = AnalysisResult.safeParse(raw);
  if (!parsed.success) {
    throw new AnalysisError(`Invalid analysis shape: ${parsed.error.message}`, 502, "We couldn't read that estimate. Please try again.");
  }
  const r = parsed.data;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    ...r,
    items: r.items.map((i) => ({
      ...i,
      grams: Math.round(i.grams),
      kcal: Math.round(i.kcal),
      protein_g: round1(i.protein_g),
      carbs_g: round1(i.carbs_g),
      fat_g: round1(i.fat_g),
      fiber_g: round1(i.fiber_g),
      sugar_g: round1(i.sugar_g),
      sodium_mg: Math.round(i.sodium_mg),
    })),
    hidden_checks: r.hidden_checks.map((h) => ({
      ...h,
      add_kcal: Math.round(h.add_kcal),
      add_protein_g: round1(h.add_protein_g),
      add_carbs_g: round1(h.add_carbs_g),
      add_fat_g: round1(h.add_fat_g),
    })),
  };
}

export class ClaudeAnalyzer implements Analyzer {
  private client: Anthropic;
  constructor(
    private model: string,
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic({ timeout: 90_000, maxRetries: 2 });
  }

  async analyze(input: AnalyzeInput): Promise<AnalysisResult> {
    let response: Anthropic.Beta.Messages.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM_PROMPT,
        output_config: { effort: "medium", format: { type: "json_schema", schema: RESULT_JSON_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: "user", content: buildUserContent(input) }],
      });
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError) {
        throw new AnalysisError("Anthropic rate limit", 503, "The food scanner is busy right now. Try again in a minute.");
      }
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        throw new AnalysisError("Anthropic auth failed: check ANTHROPIC_API_KEY", 503, "The food scanner isn't available right now.");
      }
      if (error instanceof Anthropic.BadRequestError) {
        throw new AnalysisError(`Anthropic bad request: ${error.message}`, 422, "We couldn't process that photo. Try a different one.");
      }
      if (error instanceof Anthropic.APIError) {
        throw new AnalysisError(`Anthropic API error ${error.status}: ${error.message}`, 502, "The food scanner had a problem. Please try again.");
      }
      throw new AnalysisError(`Anthropic connection error: ${String(error)}`, 502, "Couldn't reach the food scanner. Check your connection and try again.");
    }

    if (response.stop_reason === "refusal") {
      throw new AnalysisError("Model refused", 422, "We can't analyze that image. Try a photo of just your meal.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new AnalysisError("Model output truncated", 502, "That meal was too complex to read in one go. Try a closer photo.");
    }
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AnalysisError("Model returned non-JSON output", 502, "We couldn't read that estimate. Please try again.");
    }
    return normalizeResult(json);
  }
}
