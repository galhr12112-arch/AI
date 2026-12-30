import express, { type NextFunction, type Request, type Response } from "express";
import { fileURLToPath } from "node:url";
import { loadUser, sameOrigin } from "./auth.ts";
import { config } from "./config.ts";
import { logError } from "./db.ts";
import { html } from "./html.ts";
import { admin } from "./routes/admin.ts";
import { account } from "./routes/account.ts";
import { cases } from "./routes/cases.ts";
import { hooks } from "./routes/hooks.ts";
import { pub } from "./routes/public.ts";
import { noNul, trackSource } from "./req.ts";
import { page } from "./views/layout.ts";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.set({
      "content-security-policy": "default-src 'none'; script-src 'self'; media-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY", "permissions-policy": "camera=(), microphone=(), geolocation=()",
      ...(config.appUrl.startsWith("https") ? { "strict-transport-security": "max-age=31536000" } : {}),
    });
    next();
  });
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url)), { maxAge: config.production ? "1h" : 0 }));
  app.use(hooks); // signed or secret-protected; reads its own raw body
  app.use((_req, res, next) => { res.set("cache-control", "private, no-store"); next(); });
  app.use((req, res, next) => { let u = req.url; try { u = decodeURIComponent(u); } catch { /* malformed: caught below */ u = "\0"; } if (u.includes("\0")) return void res.status(400).type("text").send("bad address"); next(); });
  app.use(sameOrigin); // before any body is read, uploads included
  app.use(express.urlencoded({ extended: false, limit: "600kb", parameterLimit: 1200 }));
  app.use((req, _res, next) => { req.body = noNul(req.body ?? {}); next(); });
  app.use(loadUser);
  app.use(trackSource);
  app.use(pub, account, cases, admin);
  const wrap = (title: string, text: string) => (req: Request) => page({ title: `${title} | לפני שחותמים`, noindex: true, user: req.user, body: html`<div class="wrap narrow"><h1>${title}</h1><p>${text}</p><p><a class="btn" href="/">לדף הבית</a></p></div>` });
  const missing = wrap("העמוד לא נמצא", "ייתכן שהקישור שגוי, או שהבדיקה נמחקה. בדיקות בלי חשבון נשמרות 30 יום.");
  const broken = wrap("משהו השתבש אצלנו", "התקלה נרשמה. נסו שוב בעוד רגע.");
  app.use((req, res) => void res.status(404).send(missing(req)));
  app.use((e: any, req: Request, res: Response, next: NextFunction) => {
    const code = Number(e?.status) >= 400 && Number(e?.status) < 500 ? Number(e.status) : 500;
    if (code === 500) void logError(`${req.method} ${req.route?.path ?? "?"}`, e);
    if (res.headersSent) return next(e);
    res.status(code).send(code === 500 ? broken(req) : missing(req));
  });
  return app;
}
