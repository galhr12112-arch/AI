import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { assertConfig, config } from './config.ts';
import { migrate, pool } from './db.ts';
import { captureError } from './services/errors.ts';
import { registerJobs, schedule } from './services/ops.ts';
import { startWorker, stopWorker } from './services/queue.ts';
import { admin } from './web/admin.ts';
import { appRoutes } from './web/app.ts';
import { auth, ensureAdmin } from './web/auth.ts';
import { headers, sameOrigin, session, type Env } from './web/http.ts';
import { html, site } from './web/layout.ts';
import { marketing } from './web/marketing.ts';
import { portal } from './web/portal.ts';
import { healthz, hooks, support } from './web/support-routes.ts';

export function buildApp() {
  const app = new Hono<Env>();
  app.use('*', headers);
  // Liveness for the host's frequent probe: no database, so an idle database can sleep. /healthz is the full check.
  app.get('/livez', (c) => c.text('ok'));
  app.get('/healthz', healthz);
  const files = serveStatic({ root: './public', onFound: (path, c) => { c.header('cache-control', /woff2$/.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'); } });
  for (const p of ['/app.css', '/app.js', '/icon.svg', '/og.png', '/fonts/*']) app.get(p, files);
  app.use('*', bodyLimit({ maxSize: 11 * 1024 * 1024, onError: (c) => c.text('הקובץ גדול מ-10MB.', 413) }));
  app.use('*', sameOrigin);
  app.use('*', session);
  app.route('/hooks', hooks);
  app.route('/support', support);
  app.route('/s', portal);
  app.route('/app', appRoutes);
  app.route('/admin', admin);
  app.route('/', auth);
  app.route('/', marketing);
  app.notFound((c) => { c.status(404); return site(c, { title: 'העמוד לא נמצא | בתוקף', noindex: true }, html`<div class="auth"><h1 style="font-size:2rem">העמוד לא נמצא</h1><p>ייתכן שהכתובת השתנתה או שאין לכם הרשאה.</p><a class="btn" href="/">לעמוד הבית</a></div>`); });
  app.onError(async (e, c) => {
    await captureError(e, { kind: 'http', route: `${c.req.method} ${routePath(c, -1)}` });
    c.status(500); return site(c, { title: 'משהו השתבש | בתוקף', noindex: true, chat: false }, html`<div class="auth"><h1 style="font-size:2rem">משהו השתבש אצלנו</h1><p>התקלה נרשמה. אפשר לחזור ולנסות שוב, ואם זה חוזר, <a href="/contact">לכתוב לנו</a>.</p><a class="btn" href="/">לעמוד הבית</a></div>`);
  });
  return app;
}

if (import.meta.main) {
  assertConfig(); await migrate(); await ensureAdmin(); registerJobs();
  const server = serve({ fetch: buildApp().fetch, port: config.port }, (i) => console.log(`betokef listening on ${i.port}`));
  if (config.runWorker) startWorker(() => schedule());
  let closing = false;
  const stop = async () => { if (closing) return; closing = true; server.close(); await stopWorker(); await pool.end(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  process.on('unhandledRejection', (e) => { void captureError(e, { kind: 'process', route: 'unhandledRejection' }); });
}
