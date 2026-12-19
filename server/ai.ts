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

/** Result of checking the AI key when the server starts. */
export type AiStatus = "ready" | "unverified" | "key_rejected";

export interface Analyzer {
  analyze(input: AnalyzeInput): Promise<AnalysisResult>;
  /** Checks that the key works, without spending a scan. */
  verify?(): Promise<AiStatus>;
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

  async verify(): Promise<AiStatus> {
    try {
      await this.client.models.retrieve(this.model);
      return "ready";
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return "key_rejected";
      return "unverified";
    }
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

// ---------- Google Gemini (free tier available) ----------

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** Converts the JSON Schema above into the OpenAPI subset Gemini's responseSchema accepts. */
export function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "additionalProperties") continue;
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    } else if (k === "items") out.items = toGeminiSchema(v);
    else out[k] = v;
  }
  return out;
}

const GEMINI_SCHEMA = toGeminiSchema(RESULT_JSON_SCHEMA);

interface GeminiResponse {
  error?: { code?: number; message?: string; status?: string; details?: { reason?: string }[] };
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}

export class GeminiAnalyzer implements Analyzer {
  private models: string[];
  /** The model the alias resolved to at startup, shown in /api/health. */
  resolvedModel: string | null = null;
  /** Thinking is capped to keep scans fast; switched off if a model rejects the setting. */
  private thinkingCap = true;
  constructor(
    private apiKey: string,
    model?: string,
    private fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {
    // Flash-Lite first: on the free tier the full Flash model took 25-90 s per scan
    // and has a smaller daily quota. The "-latest" aliases follow Google's current
    // models; verify() picks the first one this key can use. GEMINI_MODEL overrides.
    this.models = model ? [model] : ["gemini-flash-lite-latest", "gemini-2.5-flash-lite", "gemini-flash-latest", "gemini-2.5-flash"];
  }

  /** Checks the key and picks the first model this key can use. */
  async verify(): Promise<AiStatus> {
    for (const model of this.models) {
      let res: Awaited<ReturnType<FetchLike>>;
      try {
        res = await this.fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
          method: "GET",
          headers: { "x-goog-api-key": this.apiKey },
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        return "unverified";
      }
      if (res.status === 200) {
        this.models = [model, ...this.models.filter((m) => m !== model)];
        const info = ((await res.json().catch(() => ({}))) ?? {}) as { name?: string; version?: string };
        this.resolvedModel = info.name?.replace(/^models\//, "") ?? model;
        return "ready";
      }
      if (res.status === 404) continue;
      const data = ((await res.json().catch(() => ({}))) ?? {}) as GeminiResponse;
      const keyProblem = data.error?.details?.some((d) => d.reason === "API_KEY_INVALID") || /api key/i.test(data.error?.message ?? "");
      if (keyProblem || res.status === 401 || res.status === 403) return "key_rejected";
      return "unverified";
    }
    return "unverified";
  }

  private body(input: AnalyzeInput, withSchema: boolean) {
    const parts: Record<string, unknown>[] = [];
    if (input.image) parts.push({ inlineData: { mimeType: input.image.mediaType, data: input.image.base64 } });
    const text = buildUserContent({ ...input, image: undefined })
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("\n\n");
    parts.push({ text });
    const system = withSchema
      ? SYSTEM_PROMPT
      : `${SYSTEM_PROMPT}\n\nReply with only a JSON object that matches this JSON Schema:\n${JSON.stringify(RESULT_JSON_SCHEMA)}`;
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        ...(withSchema ? { responseSchema: GEMINI_SCHEMA } : {}),
        maxOutputTokens: 8192,
        temperature: 0.2,
        // Long thinking made scans take 50-90 s on the free tier. A small budget keeps
        // them fast; nutrition estimates gain little from long reasoning.
        ...(this.thinkingCap ? { thinkingConfig: { thinkingBudget: 512 } } : {}),
      },
    };
  }

  private async callOnce(model: string, input: AnalyzeInput, withSchema: boolean): Promise<{ status: number; data: GeminiResponse }> {
    try {
      const res = await this.fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(this.body(input, withSchema)),
        signal: AbortSignal.timeout(90_000),
      });
      return { status: res.status, data: ((await res.json().catch(() => ({}))) ?? {}) as GeminiResponse };
    } catch (error) {
      const timedOut = (error as { name?: string })?.name === "TimeoutError";
      throw new AnalysisError(
        `Gemini ${timedOut ? "timeout after 90 s" : "connection error"}: ${String(error)}`,
        timedOut ? 504 : 502,
        timedOut ? "The food scanner took too long. Please try again." : "Couldn't reach the food scanner. Check your connection and try again.",
      );
    }
  }

  /**
   * One automatic retry for brief failures (dropped connection, 500/502/503 "overloaded"),
   * which the free tier sees from time to time. Timeouts are not retried, so a user never waits twice.
   */
  private async call(model: string, input: AnalyzeInput, withSchema: boolean): Promise<{ status: number; data: GeminiResponse }> {
    try {
      const first = await this.callOnce(model, input, withSchema);
      if (![500, 502, 503].includes(first.status)) return first;
      console.warn(`[ai] Gemini ${first.status} (${first.data.error?.message ?? "no message"}), retrying once`);
    } catch (error) {
      if (!(error instanceof AnalysisError) || error.status === 504) throw error;
      console.warn(`[ai] ${error.message}, retrying once`);
    }
    await new Promise((r) => setTimeout(r, this.retryDelayMs));
    return this.callOnce(model, input, withSchema);
  }

  /** Pause before the retry; tests set it to 0. */
  retryDelayMs = 1500;

  async analyze(input: AnalyzeInput): Promise<AnalysisResult> {
    let result: { status: number; data: GeminiResponse } | null = null;
    for (const model of this.models) {
      result = await this.call(model, input, true);
      if (result.status === 400 && this.thinkingCap && /thinking/i.test(result.data.error?.message ?? "")) {
        console.warn(`[ai] ${model} rejected the thinking budget; sending requests without it`);
        this.thinkingCap = false;
        result = await this.call(model, input, true);
      }
      // Some models reject parts of a response schema: retry once with the schema in the prompt.
      const keyProblem = result.data.error?.details?.some((d) => d.reason === "API_KEY_INVALID");
      if (result.status === 400 && !keyProblem && /schema/i.test(result.data.error?.message ?? "")) {
        result = await this.call(model, input, false);
      }
      if (result.status !== 404) break;
    }
    const { status, data } = result!;

    if (status !== 200) {
      const msg = data.error?.message ?? "";
      const keyProblem = data.error?.details?.some((d) => d.reason === "API_KEY_INVALID") || /api key/i.test(msg);
      if (keyProblem || status === 401 || status === 403) {
        throw new AnalysisError(`Gemini auth failed (${status}): check GEMINI_API_KEY. ${msg}`, 503, "The food scanner isn't available right now.");
      }
      if (status === 429) {
        throw new AnalysisError(`Gemini quota or rate limit: ${msg}`, 503, "The free food scanner is at its limit right now. Try again in a few minutes, or log by search.");
      }
      if (status === 400) {
        throw new AnalysisError(`Gemini bad request: ${msg}`, 422, "We couldn't process that photo. Try a different one.");
      }
      throw new AnalysisError(`Gemini API error ${status}: ${msg}`, 502, "The food scanner had a problem. Please try again.");
    }

    if (data.promptFeedback?.blockReason) {
      throw new AnalysisError(`Gemini blocked prompt: ${data.promptFeedback.blockReason}`, 422, "We can't analyze that image. Try a photo of just your meal.");
    }
    const candidate = data.candidates?.[0];
    if (!candidate) throw new AnalysisError("Gemini returned no candidates", 502, "We couldn't read that estimate. Please try again.");
    if (candidate.finishReason === "MAX_TOKENS") {
      throw new AnalysisError("Gemini output truncated", 502, "That meal was too complex to read in one go. Try a closer photo.");
    }
    if (candidate.finishReason && candidate.finishReason !== "STOP") {
      throw new AnalysisError(`Gemini stopped: ${candidate.finishReason}`, 422, "We can't analyze that image. Try a photo of just your meal.");
    }
    const text = (candidate.content?.parts ?? []).flatMap((p) => (p.thought || !p.text ? [] : [p.text])).join("");
    let json: unknown;
    try {
      json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      throw new AnalysisError("Gemini returned non-JSON output", 502, "We couldn't read that estimate. Please try again.");
    }
    return normalizeResult(json);
  }
}
