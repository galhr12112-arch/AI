import express, { type Request, type Response, type NextFunction } from "express";
import cookieParser from "cookie-parser";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import Stripe from "stripe";
import type { DB } from "./db.js";
import { tx } from "./db.js";
import {
  createSession,
  destroySession,
  hashPassword,
  verifyPassword,
  requireAuth,
  setSessionCookie,
  SESSION_COOKIE,
  RateLimiter,
  type AuthedRequest,
} from "./auth.js";
import {
  adaptiveTdee,
  addDays,
  computeTargets,
  forecast,
  formulaTdee,
  isValidDate,
  streak,
  weeklyInsights,
  weightTrend,
  type DaySummary,
  type Profile,
} from "./nutrition.js";
import { searchFoods } from "./foods.js";
import { BarcodeError, BarcodeLookup } from "./barcode.js";
import { AnalysisError, type Analyzer, type AnalysisResult, type AiStatus } from "./ai.js";
import { Billing, billingSummary, isPro, type UserBillingRow } from "./billing.js";

export interface AppOptions {
  db: DB;
  analyzer: Analyzer | null;
  /** Which AI service analyzes meals, shown to users in the privacy note. */
  aiProvider?: "claude" | "gemini" | null;
  barcode?: BarcodeLookup;
  /** Result of the startup key check. Without it the key is assumed to work. */
  aiStatus?: () => AiStatus;
  /** The AI model in use, for /api/health. */
  aiModel?: () => string | null;
  /** Deployed commit, shown in Settings to spot stale deploys. */
  version?: string;
  billing: Billing | null;
  freeDailyScans: number;
  secureCookies: boolean;
  staticDir?: string;
  prices: { monthly: string; yearly: string; trialDays: number };
  /** Max sign-up / login attempts per 15 minutes per key. */
  authAttemptsPer15Min?: number;
}

const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;

const ProfileSchema = z.object({
  sex: z.enum(["female", "male", "unspecified"]),
  birthYear: z.number().int().min(1900).max(new Date().getUTCFullYear() - 13),
  heightCm: z.number().min(100).max(250),
  weightKg: z.number().min(30).max(350),
  activity: z.enum(["sedentary", "light", "moderate", "active", "athlete"]),
  goal: z.enum(["lose", "maintain", "gain"]),
  paceKgPerWeek: z.number().min(0).max(1.5),
  goalWeightKg: z.number().min(30).max(350).nullable(),
  units: z.enum(["metric", "imperial"]),
  customKcal: z.number().int().min(800).max(8000).nullable(),
});

const EntrySchema = z.object({
  date: z.string().refine(isValidDate, "Invalid date"),
  meal: z.enum(MEALS),
  name: z.string().trim().min(1).max(120),
  portion: z.string().max(120).default(""),
  grams: z.number().min(0).max(5000).nullable().default(null),
  kcal: z.number().min(0).max(10000),
  protein: z.number().min(0).max(1000).default(0),
  carbs: z.number().min(0).max(1000).default(0),
  fat: z.number().min(0).max(1000).default(0),
  fiber: z.number().min(0).max(500).default(0),
  sugar: z.number().min(0).max(1000).default(0),
  sodium: z.number().min(0).max(50000).default(0),
  source: z.enum(["database", "barcode", "ai_photo", "ai_text", "quick", "favorite", "copy"]),
});

type Entry = z.infer<typeof EntrySchema> & { id: number };

const today = () => new Date().toISOString().slice(0, 10);

function body<T extends z.ZodTypeAny>(schema: T, req: Request): z.infer<T> {
  const r = schema.safeParse(req.body);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new HttpError(400, `${issue.path.join(".") || "input"}: ${issue.message}`);
  }
  return r.data;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

const wrap =
  (fn: (req: AuthedRequest, res: Response) => unknown | Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req as AuthedRequest, res)).catch(next);

export function createApp(opts: AppOptions) {
  const { db } = opts;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  // Stripe needs the raw body for signature verification, so this route comes before express.json().
  app.post("/api/billing/webhook", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
    if (!opts.billing) {
      res.status(503).json({ error: "Billing not configured" });
      return;
    }
    try {
      const r = await opts.billing.handleWebhook(req.body as Buffer, req.header("stripe-signature"));
      res.json({ received: true, ...r });
    } catch (e) {
      console.warn("[webhook] rejected:", (e as Error).message);
      res.status(400).json({ error: "Invalid webhook" });
    }
  });

  app.use(express.json({ limit: "8mb" }));
  app.use(cookieParser());

  // CSRF defense: state-changing API calls must carry a custom header, which
  // browsers will not send cross-origin without a CORS preflight we never allow.
  app.use("/api", (req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && req.header("x-forkcast") !== "1") {
      res.status(403).json({ error: "Missing request header" });
      return;
    }
    next();
  });

  const auth = requireAuth(db);
  const loginLimiter = new RateLimiter(opts.authAttemptsPer15Min ?? 10, 15 * 60_000);
  const aiLimiter = new RateLimiter(20, 60_000);
  const barcodeLimiter = new RateLimiter(30, 60_000);
  const barcode = opts.barcode ?? new BarcodeLookup();

  // ---------- helpers ----------

  const getUser = (id: number) => db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserBillingRow & {
    name: string;
    profile: string | null;
    created_at: string;
  };

  const getProfile = (id: number): Profile | null => {
    const u = db.prepare("SELECT profile FROM users WHERE id = ?").get(id) as { profile: string | null } | undefined;
    return u?.profile ? (JSON.parse(u.profile) as Profile) : null;
  };

  const latestWeight = (id: number): number | null => {
    const r = db.prepare("SELECT kg FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 1").get(id) as { kg: number } | undefined;
    return r?.kg ?? null;
  };

  const dailyTotals = (id: number, from: string, to: string): DaySummary[] =>
    db
      .prepare(
        `SELECT date, ROUND(SUM(kcal)) AS kcal, ROUND(SUM(protein)) AS protein, ROUND(SUM(carbs)) AS carbs,
         ROUND(SUM(fat)) AS fat, ROUND(SUM(fiber)) AS fiber, COUNT(*) AS entries
         FROM entries WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`,
      )
      .all(id, from, to) as unknown as DaySummary[];

  const weightsFor = (id: number, from = "0000-00-00") =>
    db.prepare("SELECT date, kg FROM weights WHERE user_id = ? AND date >= ? ORDER BY date").all(id, from) as unknown as {
      date: string;
      kg: number;
    }[];

  /** Full plan: targets use the adaptive TDEE for Pro members when there's enough data. */
  const planFor = (id: number, day: string) => {
    const profile = getProfile(id);
    if (!profile) return null;
    const pro = isPro(getUser(id));
    const weight = latestWeight(id) ?? profile.weightKg;
    const fTdee = formulaTdee(profile, weight);
    const intake = dailyTotals(id, addDays(day, -27), day).map((d) => ({ date: d.date, kcal: d.kcal }));
    const adaptive = adaptiveTdee(intake, weightsFor(id, addDays(day, -27)), fTdee, day);
    const targets = computeTargets(profile, { currentWeightKg: weight, adaptiveTdee: pro ? adaptive.tdee : null });
    return { profile, targets, adaptive, weight, pro };
  };

  const scansUsed = (id: number) => {
    const r = db.prepare("SELECT count FROM ai_usage WHERE user_id = ? AND day = ?").get(id, today()) as { count: number } | undefined;
    return r?.count ?? 0;
  };

  const me = (id: number) => {
    const u = getUser(id);
    const pro = isPro(u);
    const used = scansUsed(id);
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      createdAt: u.created_at,
      profile: u.profile ? JSON.parse(u.profile) : null,
      billing: billingSummary(u),
      scans: { used, limit: pro ? null : opts.freeDailyScans, remaining: pro ? null : Math.max(0, opts.freeDailyScans - used) },
    };
  };

  // ---------- public ----------

  // "missing_key" when no AI key is set; otherwise the startup key check's result.
  const aiState = (): AiStatus | "missing_key" => (opts.analyzer ? (opts.aiStatus?.() ?? "ready") : "missing_key");
  const aiOn = () => !!opts.analyzer && aiState() !== "key_rejected";

  app.get("/api/health", (_req, res) => res.json({ ok: true, version: opts.version ?? "dev", ai: aiState(), aiProvider: opts.analyzer ? (opts.aiProvider ?? "claude") : null, aiModel: opts.aiModel?.() ?? null }));

  app.get("/api/config", (_req, res) =>
    res.json({
      aiEnabled: aiOn(),
      aiStatus: aiState(),
      aiProvider: opts.analyzer ? (opts.aiProvider ?? "claude") : null,
      version: opts.version ?? "dev",
      billingEnabled: !!opts.billing,
      freeDailyScans: opts.freeDailyScans,
      prices: opts.prices,
    }),
  );

  const Credentials = z.object({
    email: z.string().trim().toLowerCase().email().max(200),
    password: z.string().min(8, "must be at least 8 characters").max(200),
    name: z.string().trim().max(60).optional(),
  });

  app.post(
    "/api/auth/signup",
    wrap((req, res) => {
      const { email, password, name } = body(Credentials, req);
      if (!loginLimiter.take(`signup:${req.ip}`)) throw new HttpError(429, "Too many attempts. Try again later.");
      const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
      if (exists) throw new HttpError(409, "An account with that email already exists. Try signing in.");
      const r = db.prepare("INSERT INTO users (email, name, pass_hash) VALUES (?, ?, ?)").run(email, name ?? "", hashPassword(password));
      const { token, expires } = createSession(db, Number(r.lastInsertRowid));
      setSessionCookie(res, token, expires, opts.secureCookies);
      res.status(201).json(me(Number(r.lastInsertRowid)));
    }),
  );

  app.post(
    "/api/auth/login",
    wrap((req, res) => {
      const { email, password } = body(Credentials.omit({ name: true }).extend({ password: z.string().min(1).max(200) }), req);
      if (!loginLimiter.take(`login:${req.ip}:${email}`)) throw new HttpError(429, "Too many attempts. Try again in 15 minutes.");
      const u = db.prepare("SELECT id, pass_hash FROM users WHERE email = ?").get(email) as { id: number; pass_hash: string } | undefined;
      if (!u || !verifyPassword(password, u.pass_hash)) throw new HttpError(401, "Email or password is incorrect.");
      const { token, expires } = createSession(db, u.id);
      setSessionCookie(res, token, expires, opts.secureCookies);
      res.json(me(u.id));
    }),
  );

  app.post("/api/auth/logout", (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) destroySession(db, token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  app.get("/api/foods", (req, res) => res.json(searchFoods(String(req.query.q ?? ""))));

  app.get(
    "/api/barcode/:code",
    auth,
    wrap(async (req, res) => {
      if (!barcodeLimiter.take(`barcode:${req.userId}`)) throw new HttpError(429, "You're scanning very fast. Wait a moment and try again.");
      try {
        const food = await barcode.lookup(String(req.params.code));
        if (!food) throw new HttpError(404, "We couldn't find that product. Try Search or Quick add.", "barcode_not_found");
        res.json(food);
      } catch (e) {
        if (e instanceof BarcodeError) throw new HttpError(e.status, e.userMessage);
        throw e;
      }
    }),
  );

  // ---------- account ----------

  app.get("/api/me", auth, wrap((req, res) => res.json(me(req.userId))));

  app.put(
    "/api/profile",
    auth,
    wrap((req, res) => {
      const p = body(ProfileSchema, req);
      const first = !getProfile(req.userId);
      db.prepare("UPDATE users SET profile = ? WHERE id = ?").run(JSON.stringify(p), req.userId);
      if (first) db.prepare("INSERT OR REPLACE INTO weights (user_id, date, kg) VALUES (?, ?, ?)").run(req.userId, today(), p.weightKg);
      res.json(me(req.userId));
    }),
  );

  /** Preview a plan without saving it (used by onboarding and settings). */
  app.post(
    "/api/plan/preview",
    auth,
    wrap((req, res) => {
      const p = body(ProfileSchema, req);
      res.json(computeTargets(p));
    }),
  );

  app.patch(
    "/api/account",
    auth,
    wrap((req, res) => {
      const { name } = body(z.object({ name: z.string().trim().max(60) }), req);
      db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, req.userId);
      res.json(me(req.userId));
    }),
  );

  app.post(
    "/api/account/delete",
    auth,
    wrap(async (req, res) => {
      const { password } = body(z.object({ password: z.string().min(1) }), req);
      const u = getUser(req.userId);
      const row = db.prepare("SELECT pass_hash FROM users WHERE id = ?").get(req.userId) as { pass_hash: string };
      if (!verifyPassword(password, row.pass_hash)) throw new HttpError(401, "Password is incorrect.");
      if (opts.billing && u.sub_id && isPro(u)) {
        await opts.billing.stripe.subscriptions.cancel(u.sub_id);
      }
      db.prepare("DELETE FROM users WHERE id = ?").run(req.userId);
      res.clearCookie(SESSION_COOKIE, { path: "/" });
      res.json({ ok: true });
    }),
  );

  // ---------- diary ----------

  app.get(
    "/api/day/:date",
    auth,
    wrap((req, res) => {
      const date = req.params.date;
      if (!isValidDate(date)) throw new HttpError(400, "Invalid date");
      const plan = planFor(req.userId, date);
      const entries = db.prepare("SELECT * FROM entries WHERE user_id = ? AND date = ? ORDER BY id").all(req.userId, date);
      const water = db.prepare("SELECT ml FROM water WHERE user_id = ? AND date = ?").get(req.userId, date) as { ml: number } | undefined;
      const loggedDates = new Set(
        (db.prepare("SELECT DISTINCT date FROM entries WHERE user_id = ? AND date >= ?").all(req.userId, addDays(date, -400)) as {
          date: string;
        }[]).map((r) => r.date),
      );
      res.json({
        date,
        entries,
        waterMl: water?.ml ?? 0,
        targets: plan?.targets ?? null,
        streak: streak(loggedDates, date),
      });
    }),
  );

  const insertEntry = (userId: number, e: z.infer<typeof EntrySchema>) => {
    const r = db
      .prepare(
        `INSERT INTO entries (user_id, date, meal, name, portion, grams, kcal, protein, carbs, fat, fiber, sugar, sodium, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, e.date, e.meal, e.name, e.portion, e.grams, e.kcal, e.protein, e.carbs, e.fat, e.fiber, e.sugar, e.sodium, e.source);
    return db.prepare("SELECT * FROM entries WHERE id = ?").get(r.lastInsertRowid) as unknown as Entry;
  };

  app.post(
    "/api/entries",
    auth,
    wrap((req, res) => {
      const list = body(z.object({ entries: z.array(EntrySchema).min(1).max(30) }), req).entries;
      const created = tx(db, () => list.map((e) => insertEntry(req.userId, e)));
      res.status(201).json(created);
    }),
  );

  app.patch(
    "/api/entries/:id",
    auth,
    wrap((req, res) => {
      const patch = body(EntrySchema.partial().omit({ source: true }), req);
      const existing = db.prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.userId) as
        | Entry
        | undefined;
      if (!existing) throw new HttpError(404, "Entry not found");
      const next = { ...existing, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Entry;
      db.prepare(
        `UPDATE entries SET date=?, meal=?, name=?, portion=?, grams=?, kcal=?, protein=?, carbs=?, fat=?, fiber=?, sugar=?, sodium=?
         WHERE id = ? AND user_id = ?`,
      ).run(next.date, next.meal, next.name, next.portion, next.grams, next.kcal, next.protein, next.carbs, next.fat, next.fiber, next.sugar, next.sodium, existing.id, req.userId);
      res.json(db.prepare("SELECT * FROM entries WHERE id = ?").get(existing.id));
    }),
  );

  app.delete(
    "/api/entries/:id",
    auth,
    wrap((req, res) => {
      const r = db.prepare("DELETE FROM entries WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
      if (!r.changes) throw new HttpError(404, "Entry not found");
      res.json({ ok: true });
    }),
  );

  /** Copy every entry of one meal (or the whole day) from one date to another. */
  app.post(
    "/api/entries/copy",
    auth,
    wrap((req, res) => {
      const { from, to, meal } = body(
        z.object({ from: z.string().refine(isValidDate), to: z.string().refine(isValidDate), meal: z.enum(MEALS).optional() }),
        req,
      );
      const src = (
        meal
          ? db.prepare("SELECT * FROM entries WHERE user_id = ? AND date = ? AND meal = ? ORDER BY id").all(req.userId, from, meal)
          : db.prepare("SELECT * FROM entries WHERE user_id = ? AND date = ? ORDER BY id").all(req.userId, from)
      ) as unknown as Entry[];
      const created = tx(db, () => src.map((e) => insertEntry(req.userId, { ...e, date: to, source: "copy" })));
      res.status(201).json(created);
    }),
  );

  app.get(
    "/api/recent",
    auth,
    wrap((req, res) => {
      const rows = db
        .prepare(
          `SELECT name, portion, grams, kcal, protein, carbs, fat, fiber, sugar, sodium, MAX(id) AS last_id, COUNT(*) AS times
           FROM entries WHERE user_id = ? GROUP BY name, ROUND(kcal) ORDER BY last_id DESC LIMIT 30`,
        )
        .all(req.userId);
      res.json(rows);
    }),
  );

  // ---------- favorites (saved meals) ----------

  const FavItem = EntrySchema.omit({ date: true, meal: true, source: true });

  app.get("/api/favorites", auth, wrap((req, res) => {
    const rows = db.prepare("SELECT * FROM favorites WHERE user_id = ? ORDER BY id DESC").all(req.userId) as {
      id: number;
      name: string;
      items: string;
    }[];
    res.json(rows.map((r) => ({ ...r, items: JSON.parse(r.items) })));
  }));

  app.post(
    "/api/favorites",
    auth,
    wrap((req, res) => {
      const { name, items } = body(z.object({ name: z.string().trim().min(1).max(80), items: z.array(FavItem).min(1).max(30) }), req);
      const count = (db.prepare("SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?").get(req.userId) as { n: number }).n;
      if (count >= 200) throw new HttpError(400, "You can save up to 200 meals.");
      const r = db.prepare("INSERT INTO favorites (user_id, name, items) VALUES (?, ?, ?)").run(req.userId, name, JSON.stringify(items));
      res.status(201).json({ id: Number(r.lastInsertRowid), name, items });
    }),
  );

  app.delete(
    "/api/favorites/:id",
    auth,
    wrap((req, res) => {
      const r = db.prepare("DELETE FROM favorites WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId);
      if (!r.changes) throw new HttpError(404, "Saved meal not found");
      res.json({ ok: true });
    }),
  );

  // ---------- water & weight ----------

  app.put(
    "/api/water/:date",
    auth,
    wrap((req, res) => {
      if (!isValidDate(req.params.date)) throw new HttpError(400, "Invalid date");
      const { ml } = body(z.object({ ml: z.number().int().min(0).max(10000) }), req);
      db.prepare("INSERT OR REPLACE INTO water (user_id, date, ml) VALUES (?, ?, ?)").run(req.userId, req.params.date, ml);
      res.json({ ml });
    }),
  );

  app.put(
    "/api/weights/:date",
    auth,
    wrap((req, res) => {
      if (!isValidDate(req.params.date)) throw new HttpError(400, "Invalid date");
      const { kg } = body(z.object({ kg: z.number().min(30).max(350) }), req);
      db.prepare("INSERT OR REPLACE INTO weights (user_id, date, kg) VALUES (?, ?, ?)").run(req.userId, req.params.date, kg);
      res.json({ date: req.params.date, kg });
    }),
  );

  app.delete(
    "/api/weights/:date",
    auth,
    wrap((req, res) => {
      db.prepare("DELETE FROM weights WHERE user_id = ? AND date = ?").run(req.userId, req.params.date);
      res.json({ ok: true });
    }),
  );

  // ---------- progress (free summary + Pro forecast/insights) ----------

  app.get(
    "/api/progress",
    auth,
    wrap((req, res) => {
      const day = isValidDate(req.query.today) ? (req.query.today as string) : today();
      const plan = planFor(req.userId, day);
      if (!plan) throw new HttpError(409, "Finish setting up your plan first.");
      const weights = weightTrend(weightsFor(req.userId));
      const days = dailyTotals(req.userId, addDays(day, -29), day);
      const base = { weights, days, targets: plan.targets, pro: plan.pro };
      if (!plan.pro) {
        res.json({ ...base, locked: true });
        return;
      }
      const trendKg = weights.length ? weights[weights.length - 1].trend : plan.weight;
      const tdee = plan.adaptive.tdee ?? plan.targets.tdee;
      res.json({
        ...base,
        locked: false,
        adaptive: plan.adaptive,
        forecast: forecast({
          trendKg,
          today: day,
          expectedIntake: plan.targets.kcal,
          tdee,
          goalWeightKg: plan.profile.goalWeightKg,
        }),
        insights: weeklyInsights(dailyTotals(req.userId, addDays(day, -13), day), plan.targets, day),
      });
    }),
  );

  // ---------- AI food analysis ----------

  const ImageInput = z.object({
    mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    base64: z.string().min(100).max(7_000_000).regex(/^[A-Za-z0-9+/=]+$/, "must be base64"),
  });

  const AnalyzeBody = z
    .object({
      image: ImageInput.optional(),
      text: z.string().trim().max(500).optional(),
      analysisId: z.string().max(64).optional(),
      correction: z.string().trim().min(1).max(300).optional(),
    })
    .refine((b) => b.image || b.text, "Add a photo or describe your meal");

  app.post(
    "/api/ai/analyze",
    auth,
    wrap(async (req, res) => {
      if (!opts.analyzer) throw new HttpError(503, "The food scanner isn't configured on this server yet.", "ai_disabled");
      if (!aiOn()) throw new HttpError(503, "The food scanner's AI key was rejected. The server owner needs to replace it.", "ai_disabled");
      const input = body(AnalyzeBody, req);
      if (!aiLimiter.take(`ai:${req.userId}`)) throw new HttpError(429, "You're scanning very fast. Wait a moment and try again.");
      const user = getUser(req.userId);
      const pro = isPro(user);

      // Corrections of an existing analysis are free (up to 3), so fixing the
      // AI's mistake never costs the user one of their scans.
      let previous: AnalysisResult | undefined;
      let analysisId = input.analysisId;
      if (input.correction) {
        if (!analysisId) throw new HttpError(400, "analysisId is required to correct an estimate");
        const row = db.prepare("SELECT result, refinements FROM ai_analyses WHERE id = ? AND user_id = ?").get(analysisId, req.userId) as
          | { result: string; refinements: number }
          | undefined;
        if (!row) throw new HttpError(404, "That estimate expired. Start a new scan.");
        if (row.refinements >= 3) throw new HttpError(429, "You've corrected this estimate 3 times. Edit the items directly instead.");
        previous = JSON.parse(row.result);
      } else if (!pro && scansUsed(req.userId) >= opts.freeDailyScans) {
        throw new HttpError(402, `You've used your ${opts.freeDailyScans} free AI scans today.`, "scan_limit");
      }

      const result = await opts.analyzer.analyze({
        image: input.image,
        text: input.text,
        previous,
        correction: input.correction,
      });

      if (input.correction && analysisId) {
        db.prepare("UPDATE ai_analyses SET result = ?, refinements = refinements + 1 WHERE id = ?").run(JSON.stringify(result), analysisId);
      } else {
        analysisId = crypto.randomUUID();
        tx(db, () => {
          db.prepare("INSERT INTO ai_analyses (id, user_id, result, created_at) VALUES (?, ?, ?, ?)").run(
            analysisId!,
            req.userId,
            JSON.stringify(result),
            Date.now(),
          );
          // Only successful food scans count against the free allowance.
          if (result.is_food) {
            db.prepare(
              "INSERT INTO ai_usage (user_id, day, count) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1",
            ).run(req.userId, today());
          }
          db.prepare("DELETE FROM ai_analyses WHERE created_at < ?").run(Date.now() - 86_400_000);
        });
      }
      res.json({ analysisId, result, scans: me(req.userId).scans });
    }),
  );

  // ---------- export ----------

  app.get(
    "/api/export.csv",
    auth,
    wrap((req, res) => {
      const rows = db.prepare("SELECT * FROM entries WHERE user_id = ? ORDER BY date, id").all(req.userId) as unknown as Entry[];
      const weights = weightsFor(req.userId);
      const esc = (v: unknown) => {
        const s = v == null ? "" : String(v);
        // Neutralize spreadsheet formula injection as well as quoting.
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
      };
      const lines = ["type,date,meal,name,portion,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sodium_mg,weight_kg"];
      for (const e of rows)
        lines.push(["food", e.date, e.meal, e.name, e.portion, e.grams, e.kcal, e.protein, e.carbs, e.fat, e.fiber, e.sugar, e.sodium, ""].map(esc).join(","));
      for (const w of weights) lines.push(["weight", w.date, "", "", "", "", "", "", "", "", "", "", "", w.kg].map(esc).join(","));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="forkcast-export-${today()}.csv"`);
      res.send(lines.join("\n") + "\n");
    }),
  );

  // ---------- billing ----------

  const needBilling = () => {
    if (!opts.billing) throw new HttpError(503, "Subscriptions aren't set up on this server yet.", "billing_disabled");
    return opts.billing;
  };

  app.post(
    "/api/billing/checkout",
    auth,
    wrap(async (req, res) => {
      const billing = needBilling();
      const { interval } = body(z.object({ interval: z.enum(["month", "year"]) }), req);
      if (isPro(getUser(req.userId))) throw new HttpError(409, "You're already a Pro member.");
      res.json({ url: await billing.createCheckout(req.userId, interval) });
    }),
  );

  app.post(
    "/api/billing/portal",
    auth,
    wrap(async (req, res) => {
      res.json({ url: await needBilling().createPortal(req.userId) });
    }),
  );

  app.post(
    "/api/billing/sync",
    auth,
    wrap(async (req, res) => {
      await needBilling().sync(req.userId);
      res.json(me(req.userId));
    }),
  );

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

  // ---------- static web app ----------
  if (opts.staticDir && fs.existsSync(opts.staticDir)) {
    const dir = opts.staticDir;
    app.use(express.static(dir, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => res.sendFile(path.join(dir, "index.html")));
  }

  // ---------- errors ----------
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof AnalysisError) {
      console.error("[ai]", err.message);
      res.status(err.status).json({ error: err.userMessage });
      return;
    }
    if (err instanceof Stripe.errors.StripeError) {
      console.error("[stripe]", err.type, err.message);
      res.status(502).json({ error: "We couldn't reach our payment provider. You haven't been charged. Please try again shortly." });
      return;
    }
    if ((err as { type?: string })?.type === "entity.too.large") {
      res.status(413).json({ error: "That photo is too large." });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: "Invalid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  });

  return app;
}
