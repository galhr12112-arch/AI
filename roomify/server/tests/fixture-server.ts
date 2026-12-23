// The real server with stand-ins for the paid-for-by-someone-else parts (AI vendors), for e2e tests only.
// The "redesign" here is a plain colour shift, so nobody can mistake it for an AI result.
import { serve } from "@hono/node-server";
import sharp from "sharp";
import type { Brain } from "../src/ai/brain.ts";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { depthEstimator, MODEL } from "../src/depth.ts";
import { readConfig } from "../src/env.ts";
import { UserError } from "../src/images.ts";

const here = (p: string) => new URL(p, import.meta.url).pathname, port = Number(process.env.PORT ?? 8791), off = process.env.AI === "off";
let n = 0;
const redesigner = { id: "fixture", notice: "Test notice: photos stay on this computer.", async run(i: { photo: Buffer; prompt: string }) {
  await new Promise((r) => setTimeout(r, 1500));
  if (i.prompt.includes("FAIL")) throw new UserError(503, "The design studio is busy. Your photo is saved, so try again in a minute.", "busy");
  return sharp(i.photo).modulate({ hue: 40 + 70 * n++, saturation: 1.5 }).toBuffer();
} };
const brain: Brain = { id: "fixture", notice: "Test notice for the assistant.",
  analyze: async () => ({ is_room: true, room: "bedroom", width_m: 4.2, depth_m: 4, height_m: 2.7, window_wall: "left", keep: [], summary: "Test summary of the room.", ideas: ["Add a reading corner"] }),
  chat: async (c) => ({ reply: `Test reply to: ${c.text}`, redesign: { wanted: true, instructions: "charcoal walls and a long desk", style: "gaming" }, scene: { wallColor: "#33353b", time: "evening" } }) };
const { app } = createApp({ db: await openDb(process.env.TEST_DATABASE_URL ? `${process.env.TEST_DATABASE_URL}_${port}` : undefined, null), config: readConfig({}), redesigner: off ? null : redesigner, brain: off ? null : brain, depth: depthEstimator(here(`../models/${MODEL.file}`)), webRoot: here("../../app/dist") });
serve({ fetch: app.fetch, port }, () => console.log(`fixture on ${port}`));
