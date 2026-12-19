// Works out which AI service to use from the environment, forgiving the
// usual setup mistakes: stray spaces or quotes around a key, Google's own
// variable names, or a key pasted into the other service's variable.

export type AiChoice =
  | { provider: "claude"; key: string | null; warnings: string[] }
  | { provider: "gemini"; key: string; warnings: string[] }
  | { provider: null; key: null; warnings: string[] };

const clean = (v: string | undefined) => {
  const s = (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  return s.length ? s : undefined;
};
const looksLikeGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");
const looksLikeAnthropicKey = (k: string) => k.startsWith("sk-ant-");

export function chooseAi(env: Record<string, string | undefined>): AiChoice {
  const warnings: string[] = [];
  let anthropic = clean(env.ANTHROPIC_API_KEY);
  let gemini = clean(env.GEMINI_API_KEY) ?? clean(env.GOOGLE_API_KEY) ?? clean(env.GEMINI_KEY);
  if (!clean(env.GEMINI_API_KEY) && gemini) warnings.push("Using GOOGLE_API_KEY/GEMINI_KEY for Gemini. The documented name is GEMINI_API_KEY.");

  if (anthropic && looksLikeGoogleKey(anthropic)) {
    warnings.push("ANTHROPIC_API_KEY holds a Google key. Using it for Gemini; move it to GEMINI_API_KEY.");
    gemini ??= anthropic;
    anthropic = undefined;
  }
  if (gemini && looksLikeAnthropicKey(gemini)) {
    warnings.push("GEMINI_API_KEY holds an Anthropic key. Using it for Claude; move it to ANTHROPIC_API_KEY.");
    anthropic ??= gemini;
    gemini = undefined;
  }

  if (anthropic) return { provider: "claude", key: anthropic, warnings };
  if (clean(env.ANTHROPIC_AUTH_TOKEN) || clean(env.ANTHROPIC_PROFILE)) return { provider: "claude", key: null, warnings };
  if (gemini) return { provider: "gemini", key: gemini, warnings };
  return { provider: null, key: null, warnings };
}
