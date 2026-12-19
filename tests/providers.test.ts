import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { GeminiAnalyzer, toGeminiSchema, RESULT_JSON_SCHEMA } from "../server/ai.js";
import { BarcodeLookup, parseProduct } from "../server/barcode.js";
import { openDb } from "../server/db.js";
import { createApp } from "../server/app.js";

const RESULT = {
  is_food: true,
  meal_name: "Toast",
  items: [{ name: "Toast", portion: "1 slice", grams: 30.4, kcal: 80.6, protein_g: 3.04, carbs_g: 14, fat_g: 1, fiber_g: 1, sugar_g: 1, sodium_mg: 150, confidence: "high" }],
  hidden_checks: [],
  notes: "One slice.",
};

type Call = { url: string; body: any; headers: Record<string, string> };
function fakeFetch(responses: { status: number; json: unknown }[]) {
  const calls: Call[] = [];
  const impl = async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    const r = responses.shift();
    if (!r) throw new Error("no more responses");
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json };
  };
  return { impl, calls };
}
const ok = (obj: unknown, extra: Record<string, unknown> = {}) => ({
  status: 200,
  json: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking…", thought: true }, { text: JSON.stringify(obj) }] }, ...extra }] },
});

test("gemini schema conversion drops additionalProperties and uppercases types", () => {
  const s = toGeminiSchema(RESULT_JSON_SCHEMA) as any;
  assert.equal(s.type, "OBJECT");
  assert.equal(s.additionalProperties, undefined);
  assert.equal(s.properties.items.type, "ARRAY");
  assert.equal(s.properties.items.items.properties.kcal.type, "NUMBER");
  assert.deepEqual(s.properties.items.items.properties.confidence.enum, ["high", "medium", "low"]);
  assert.ok(!JSON.stringify(s).includes("additionalProperties"));
});

test("gemini: sends image, key header and schema; ignores thought parts; normalizes", async () => {
  const f = fakeFetch([ok(RESULT)]);
  const a = new GeminiAnalyzer("key-123", undefined, f.impl as any);
  const r = await a.analyze({ image: { mediaType: "image/jpeg", base64: "AAAA" }, text: "with butter" });
  assert.equal(r.items[0].kcal, 81);
  assert.equal(r.items[0].protein_g, 3);
  const c = f.calls[0];
  assert.match(c.url, /models\/gemini-flash-lite-latest:generateContent$/);
  assert.equal(c.headers["x-goog-api-key"], "key-123");
  assert.deepEqual(c.body.contents[0].parts[0], { inlineData: { mimeType: "image/jpeg", data: "AAAA" } });
  assert.match(c.body.contents[0].parts[1].text, /with butter/);
  assert.equal(c.body.generationConfig.responseMimeType, "application/json");
  assert.ok(c.body.generationConfig.responseSchema);
});

test("gemini: falls back to the pinned model on 404 and retries without schema on a schema error", async () => {
  const f = fakeFetch([
    { status: 404, json: { error: { code: 404, message: "model not found" } } },
    { status: 400, json: { error: { code: 400, message: "Invalid JSON payload: responseSchema unknown field" } } },
    ok(RESULT),
  ]);
  const r = await new GeminiAnalyzer("k", undefined, f.impl as any).analyze({ text: "toast" });
  assert.equal(r.meal_name, "Toast");
  assert.match(f.calls[1].url, /gemini-2\.5-flash-lite:/);
  assert.equal(f.calls[2].body.generationConfig.responseSchema, undefined);
  assert.match(f.calls[2].body.systemInstruction.parts[0].text, /JSON Schema/);
});

test("gemini: maps errors to friendly messages", async () => {
  const cases: [{ status: number; json: unknown }, number, RegExp][] = [
    [{ status: 400, json: { error: { message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] } } }, 503, /isn't available/],
    [{ status: 429, json: { error: { message: "quota" } } }, 503, /limit/],
    [{ status: 418, json: {} }, 502, /problem/],
    [{ status: 200, json: { promptFeedback: { blockReason: "SAFETY" } } }, 422, /can't analyze/],
    [ok(RESULT, { finishReason: "MAX_TOKENS" }), 502, /too complex/],
    [ok(RESULT, { finishReason: "SAFETY" }), 422, /can't analyze/],
    [{ status: 200, json: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "not json" }] } }] } }, 502, /couldn't read/],
  ];
  for (const [resp, status, msg] of cases) {
    const f = fakeFetch([resp]);
    await assert.rejects(new GeminiAnalyzer("k", "m", f.impl as any).analyze({ text: "x" }), (e: any) => e.status === status && msg.test(e.userMessage));
  }
  const failing = async () => {
    throw new TypeError("fetch failed");
  };
  const g = new GeminiAnalyzer("k", "m", failing as any);
  g.retryDelayMs = 0;
  await assert.rejects(g.analyze({ text: "x" }), (e: any) => e.status === 502);
});

test("barcode: parses Open Food Facts products", () => {
  const p = parseProduct("7290000000001", {
    product_name: "",
    product_name_he: "יוגורט",
    brands: "Tnuva, Other",
    serving_size: "1 cup (150 g)",
    serving_quantity: "150",
    nutriments: { "energy-kcal_100g": 61.2, proteins_100g: 3.53, carbohydrates_100g: 4.7, fat_100g: 3, sugars_100g: 4.7, salt_100g: 0.125 },
  })!;
  assert.equal(p.name, "יוגורט");
  assert.equal(p.brand, "Tnuva");
  assert.deepEqual(p.serving, { label: "1 cup (150 g)", grams: 150 });
  assert.equal(p.servingIsDefault, false);
  assert.equal(p.per100.kcal, 61);
  assert.equal(p.per100.protein, 3.5);
  assert.equal(p.per100.sodium, 50);

  const kj = parseProduct("12345678", { product_name: "Bar", nutriments: { "energy-kj_100g": 2092 } })!;
  assert.equal(kj.per100.kcal, 500);
  assert.deepEqual(kj.serving, { label: "100 g", grams: 100 });
  assert.equal(kj.servingIsDefault, true);

  assert.equal(parseProduct("12345678", { product_name: "No energy", nutriments: {} }), null);
});

test("barcode lookup: found, not found, cache, invalid, upstream errors", async () => {
  const f = fakeFetch([
    { status: 200, json: { status: 1, product: { product_name: "Cola", nutriments: { "energy-kcal_100g": 42 }, serving_quantity: 330, serving_size: "330 ml" } } },
    { status: 404, json: { status: 0 } },
    { status: 503, json: {} },
  ]);
  const b = new BarcodeLookup(f.impl as any);
  assert.equal((await b.lookup("5449000000996"))!.name, "Cola");
  assert.equal((await b.lookup("5449000000996"))!.per100.kcal, 42); // cached: no second request
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].url, /world\.openfoodfacts\.org\/api\/v2\/product\/5449000000996\.json/);
  assert.match(f.calls[0].headers["User-Agent"], /^Forkcast/);
  assert.equal(await b.lookup("00000000"), null);
  await assert.rejects(b.lookup("11111111"), (e: any) => e.status === 502);
  const upc = fakeFetch([
    { status: 404, json: { status: 0 } },
    { status: 200, json: { status: 1, product: { product_name: "Cereal", nutriments: { "energy-kcal_100g": 370 } } } },
  ]);
  assert.equal((await new BarcodeLookup(upc.impl as any).lookup("012345678905"))!.name, "Cereal");
  assert.match(upc.calls[1].url, /product\/0012345678905\.json/);
  await assert.rejects(b.lookup("12ab"), (e: any) => e.status === 400);
});

test("barcode API route requires auth and returns food or 404", async () => {
  const f = fakeFetch([
    { status: 200, json: { status: 1, product: { product_name: "Oats", nutriments: { "energy-kcal_100g": 380, proteins_100g: 13 } } } },
    { status: 404, json: { status: 0 } },
  ]);
  const app = createApp({
    db: openDb(":memory:"),
    analyzer: null,
    billing: null,
    freeDailyScans: 2,
    secureCookies: false,
    authAttemptsPer15Min: 1000,
    barcode: new BarcodeLookup(f.impl as any),
    prices: { monthly: "$7.99", yearly: "$39.99", trialDays: 7 },
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${base}/api/barcode/12345678`)).status, 401);
    const s = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forkcast": "1" },
      body: JSON.stringify({ email: "b@example.com", password: "correct horse 1" }),
    });
    const cookie = s.headers.get("set-cookie")!.split(";")[0];
    const found = await fetch(`${base}/api/barcode/12345678`, { headers: { cookie } });
    assert.equal(found.status, 200);
    const food = await found.json();
    assert.equal(food.name, "Oats");
    assert.equal(food.per100.kcal, 380);
    const missing = await fetch(`${base}/api/barcode/87654321`, { headers: { cookie } });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, "barcode_not_found");
    const add = await fetch(`${base}/api/entries`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forkcast": "1", cookie },
      body: JSON.stringify({ entries: [{ date: new Date().toISOString().slice(0, 10), meal: "breakfast", name: "Oats", portion: "100 g", grams: 100, kcal: 380, source: "barcode" }] }),
    });
    assert.ok(add.status < 300, `entry with source barcode accepted (got ${add.status})`);
    const cfg = await (await fetch(`${base}/api/config`)).json();
    assert.equal(cfg.aiProvider, null);
  } finally {
    server.close();
  }
});

import { chooseAi } from "../server/aiConfig.js";

test("chooseAi forgives common key setup mistakes", () => {
  assert.deepEqual(chooseAi({}).provider, null);
  assert.deepEqual(chooseAi({ GEMINI_API_KEY: "   " }).provider, null);
  const g = chooseAi({ GEMINI_API_KEY: '  "AIzaSyTest"\n' });
  assert.equal(g.provider, "gemini");
  assert.equal(g.key, "AIzaSyTest");
  assert.equal(chooseAi({ GOOGLE_API_KEY: "AIzaX" }).key, "AIzaX");
  const misplaced = chooseAi({ ANTHROPIC_API_KEY: "AQ.Abc123" });
  assert.equal(misplaced.provider, "gemini");
  assert.equal(misplaced.key, "AQ.Abc123");
  assert.match(misplaced.warnings[0], /Google key/);
  const swapped = chooseAi({ GEMINI_API_KEY: "sk-ant-api03-x" });
  assert.equal(swapped.provider, "claude");
  assert.equal(swapped.key, "sk-ant-api03-x");
  const both = chooseAi({ ANTHROPIC_API_KEY: "sk-ant-1", GEMINI_API_KEY: "AIza2" });
  assert.equal(both.provider, "claude");
  assert.equal(chooseAi({ ANTHROPIC_PROFILE: "work" }).provider, "claude");
});

test("gemini verify: picks the first available model, detects rejected keys", async () => {
  const f = fakeFetch([{ status: 404, json: {} }, { status: 200, json: { name: "models/gemini-2.5-flash-lite" } }, ok(RESULT)]);
  const a = new GeminiAnalyzer("k", undefined, f.impl as any);
  assert.equal(await a.verify(), "ready");
  await a.analyze({ text: "toast" });
  assert.match(f.calls[2].url, /gemini-2\.5-flash-lite:generateContent/);
  assert.equal(f.calls[0].body, null);

  const bad = fakeFetch([{ status: 400, json: { error: { message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] } } }]);
  assert.equal(await new GeminiAnalyzer("k", undefined, bad.impl as any).verify(), "key_rejected");
  const down = async () => {
    throw new TypeError("fetch failed");
  };
  assert.equal(await new GeminiAnalyzer("k", undefined, down as any).verify(), "unverified");
});

test("config and scanning follow the key status", async () => {
  let status: "ready" | "unverified" | "key_rejected" = "ready";
  const app = createApp({
    db: openDb(":memory:"),
    analyzer: new GeminiAnalyzer("k", "m", (async () => ({ ok: true, status: 200, json: async () => ok(RESULT).json })) as any),
    aiProvider: "gemini",
    aiStatus: () => status,
    version: "abc1234",
    billing: null,
    freeDailyScans: 2,
    secureCookies: false,
    authAttemptsPer15Min: 1000,
    prices: { monthly: "$7.99", yearly: "$39.99", trialDays: 7 },
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    let cfg = await (await fetch(`${base}/api/config`)).json();
    assert.deepEqual([cfg.aiEnabled, cfg.aiStatus, cfg.aiProvider, cfg.version], [true, "ready", "gemini", "abc1234"]);
    const s = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forkcast": "1" },
      body: JSON.stringify({ email: "s@example.com", password: "correct horse 1" }),
    });
    const cookie = s.headers.get("set-cookie")!.split(";")[0];
    const scan = () =>
      fetch(`${base}/api/ai/analyze`, { method: "POST", headers: { "content-type": "application/json", "x-forkcast": "1", cookie }, body: JSON.stringify({ text: "toast" }) });
    const r1 = await scan();
    assert.equal(r1.status, 200);
    assert.equal((await r1.json()).result.meal_name, "Toast");

    status = "key_rejected";
    cfg = await (await fetch(`${base}/api/config`)).json();
    assert.deepEqual([cfg.aiEnabled, cfg.aiStatus], [false, "key_rejected"]);
    const r2 = await scan();
    assert.equal(r2.status, 503);
    assert.match((await r2.json()).error, /rejected/);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.deepEqual([health.version, health.ai], ["abc1234", "key_rejected"]);
  } finally {
    server.close();
  }
});

test("gemini: retries once after a dropped connection or a 503, not after a timeout", async () => {
  let n = 0;
  const flaky = async () => {
    if (n++ === 0) throw new TypeError("fetch failed");
    return { ok: true, status: 200, json: async () => ok(RESULT).json };
  };
  const a = new GeminiAnalyzer("k", "m", flaky as any);
  a.retryDelayMs = 0;
  assert.equal((await a.analyze({ text: "toast" })).meal_name, "Toast");
  assert.equal(n, 2);

  const f = fakeFetch([{ status: 503, json: { error: { message: "The model is overloaded." } } }, ok(RESULT)]);
  const b = new GeminiAnalyzer("k", "m", f.impl as any);
  b.retryDelayMs = 0;
  assert.equal((await b.analyze({ text: "toast" })).meal_name, "Toast");
  assert.equal(f.calls.length, 2);

  const twice = fakeFetch([{ status: 503, json: {} }, { status: 503, json: {} }]);
  const c = new GeminiAnalyzer("k", "m", twice.impl as any);
  c.retryDelayMs = 0;
  await assert.rejects(c.analyze({ text: "x" }), (e: any) => e.status === 502);

  let calls = 0;
  const slow = async () => {
    calls++;
    const e = new Error("signal timed out");
    e.name = "TimeoutError";
    throw e;
  };
  const d = new GeminiAnalyzer("k", "m", slow as any);
  d.retryDelayMs = 0;
  await assert.rejects(d.analyze({ text: "x" }), (e: any) => e.status === 504 && /too long/.test(e.userMessage));
  assert.equal(calls, 1);
});

test("gemini: caps thinking, drops the cap if a model rejects it, reports the resolved model", async () => {
  const f = fakeFetch([
    { status: 200, json: { name: "models/gemini-9-flash" } },
    { status: 400, json: { error: { message: "Thinking budget is not supported for this model." } } },
    ok(RESULT),
    ok(RESULT),
  ]);
  const a = new GeminiAnalyzer("k", undefined, f.impl as any);
  assert.equal(await a.verify(), "ready");
  assert.equal(a.resolvedModel, "gemini-9-flash");
  await a.analyze({ text: "toast" });
  assert.deepEqual(f.calls[1].body.generationConfig.thinkingConfig, { thinkingBudget: 512 });
  assert.equal(f.calls[2].body.generationConfig.thinkingConfig, undefined);
  await a.analyze({ text: "toast" });
  assert.equal(f.calls[3].body.generationConfig.thinkingConfig, undefined);
});
