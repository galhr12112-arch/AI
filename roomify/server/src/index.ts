import { serve } from "@hono/node-server";
import { chooseBrain } from "./ai/brain.ts";
import { chooseRedesigner } from "./ai/redesign.ts";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { depthEstimator, MODEL } from "./depth.ts";
import { loadDotEnv, readConfig } from "./env.ts";

const here = (p: string) => new URL(p, import.meta.url).pathname;
loadDotEnv(here("../.env"));
const config = readConfig(process.env);
const db = await openDb(config.databaseUrl, config.dataDir);
const redesigner = chooseRedesigner(config), brain = chooseBrain(config), depth = depthEstimator(here(`../models/${MODEL.file}`));
const { app, studio } = createApp({ db, config, redesigner, brain, depth, webRoot: here("../../app/dist") });
await studio.resume();
const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (i) => {
  console.log(`Roomify 3D on http://localhost:${i.port}`);
  console.log(`  database   ${config.databaseUrl ? "Postgres" : `embedded, in ${config.dataDir}`}`);
  console.log(`  redesign   ${redesigner?.id ?? "OFF: set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN"}`);
  console.log(`  assistant  ${brain?.id ?? "OFF: set GEMINI_API_KEY (free) or the Cloudflare keys"}`);
  console.log(`  3D depth   ${depth.available ? "on" : "OFF: run npm run fetch-model"}`);
});
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { server.close(); void db.close().finally(() => process.exit(0)); });
