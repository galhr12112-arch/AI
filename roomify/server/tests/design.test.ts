import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import { FLOORS, ROOM_TYPES, STYLE_IDS } from "../../shared/catalog.ts";
import { addItem, alternatives, applyScene, furnish, MODELS, modelById, mount, moveItem, reach, readDesign, removeItem, replaceItem, resize, restyle, riders, sizeOf, type RoomDesign } from "../../shared/design.ts";
import { readUpload } from "../src/images.ts";
import { rebuild } from "../src/reconstruct.ts";
import { vision } from "../src/vision.ts";

const read = (d: unknown) => readDesign(d, ROOM_TYPES.map((r) => r.id), STYLE_IDS, FLOORS);
const inside = (d: RoomDesign) => d.items.every((i) => { const [x, z] = mount(modelById(i.model)!.kind) === "wall" ? [0, 0] : reach(i); return Math.abs(i.x) + x <= d.width / 2 + 0.02 && Math.abs(i.z) + z <= d.depth / 2 + 0.02; });
const room = () => furnish("bedroom", "cozy", [4.2, 4, 2.6]), at = (d: RoomDesign, kind: string) => d.items.find((i) => modelById(i.model)!.kind === kind)!;

test("every room and style is furnished with pieces that exist and fit", () => {
  for (const r of ROOM_TYPES) for (const s of STYLE_IDS) { const d = furnish(r.id, s, r.size as [number, number, number]), back = read(JSON.parse(JSON.stringify(d))); assert.ok(back, `${r.id} ${s}`); assert.equal(back.items.length, d.items.length); assert.ok(d.items.length > 3); }
  assert.equal(new Set(MODELS.map((m) => m.id)).size, MODELS.length);
  for (const m of MODELS) for (const f of [`../assets/thumbs/${m.id}.webp`]) assert.ok(existsSync(new URL(f, import.meta.url)), `${m.id} has a picture`);
});
test("swapping a piece keeps its place, the rest of the room and what stands on it", () => {
  const d = room(), bed = at(d, "bed");
  for (const m of alternatives("bed")) { const n = replaceItem(d, bed.id, m.id), b = n.items.find((i) => i.id === bed.id)!; assert.equal(b.model, m.id); assert.equal(b.rot, bed.rot); assert.ok(Math.abs(b.z - sizeOf(b)[2] / 2 - (bed.z - sizeOf(bed)[2] / 2)) < 0.05, "its back stays at the wall"); assert.equal(n.items.length, d.items.length); }
  const table = at(d, "nightstand"), [lamp] = riders(d, table.id); assert.ok(lamp);
  for (const m of alternatives("nightstand")) { const n = replaceItem(d, table.id, m.id); assert.ok(Math.abs(n.items.find((i) => i.id === lamp.id)!.y - m.size[1]) < 0.02, `the lamp stands on ${m.id}`); }
  const moved = moveItem(d, table.id, { x: table.x * 0.8, rot: 0.5 }); assert.equal(riders(moved, table.id)[0]?.id, lamp.id, "the lamp moves along");
  assert.ok(!removeItem(d, table.id).items.some((i) => i.id === lamp.id), "nothing is left floating");
});
test("every piece can be added, and nothing leaves the room", () => {
  const d = room(); for (const m of MODELS) { const r = addItem(d, m.id)!; assert.ok(r.design.items.some((i) => i.id === r.id)); assert.ok(inside(r.design), m.id); }
  for (const w of [2.4, 3, 8]) assert.ok(inside(resize(d, { width: w, depth: w })), `${w} m`);
  const r = restyle(d, "japanese"); assert.equal(r.items.length, d.items.length); assert.equal(at(r, "bed").x, at(d, "bed").x);
});
test("assistant suggestions change only what they name", () => {
  const d = room(), n = applyScene(d, { wallColor: "#223344", time: "evening", add: ["mirror", "nonsense"], width: 900, style: "castle", evil: 1 });
  assert.equal(n.wall.color, "#223344"); assert.equal(n.time, "evening"); assert.equal(n.width, 12); assert.equal(n.style, d.style); assert.ok(n.items.some((i) => modelById(i.model)!.kind === "mirror")); assert.ok(read(n));
});
test("designs that make no sense are refused", () => {
  const d = room();
  for (const bad of [null, [], {}, { ...d, v: 2 }, { ...d, width: "4" }, { ...d, room: "castle" }, { ...d, items: [{ ...d.items[0], model: "throne" }] }, { ...d, items: [d.items[0], d.items[0]] }, { ...d, items: [{ ...d.items[0], x: Infinity }] }, { ...d, items: Array(500).fill(d.items[0]) }]) assert.equal(read(bad), null);
  const sly = read({ ...d, items: [{ ...d.items[0], img: "https://evil.example/x.png", tint: "red;" }] })!; assert.equal(sly.items[0]!.img, undefined); assert.equal(sly.items[0]!.tint, undefined);
});

const models = new URL("../models", import.meta.url).pathname, sight = vision(models);
test("a photo of a room is rebuilt with its furniture, brick wall and evening light", { skip: !sight.full && "the photo models aren't downloaded" }, async () => {
  const up = await readUpload(readFileSync(new URL("./fixtures/living-room.jpg", import.meta.url))), s = await sight.look(up.bytes), p = await sharp(up.bytes).resize(640, 640, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const r = rebuild({ w: p.info.width, h: p.info.height, rgb: new Uint8Array(p.data) }, s, "living", "contemporary")!; assert.ok(r);
  const d = r.design, kinds = d.items.map((i) => modelById(i.model)!.kind);
  // The picture shows a room of 5.4 by 4.8 by 2.7 metres.
  assert.ok(d.width > 3.6 && d.width < 6.5 && d.depth > 3.6 && d.depth < 6.5 && d.height > 2.2 && d.height < 3.1, `${d.width} × ${d.depth} × ${d.height}`);
  for (const k of ["sofa", "armchair", "coffee-table", "rug", "pendant", "floor-lamp", "plant", "art"]) assert.ok(kinds.includes(k), `finds the ${k}, got ${kinds}`);
  assert.equal(at(d, "sofa").model, "cognac-leather-sofa"); assert.equal(d.accent?.wall, "back"); assert.equal(d.accent?.finish, "brick"); assert.equal(d.time, "evening"); assert.equal(d.windows[0]?.wall, "left"); assert.ok(r.crops.length >= 1); assert.ok(read(d));
  const blank = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#4477aa" } }).jpeg().toBuffer(), q = await sharp(blank).raw().toBuffer();
  assert.equal(rebuild({ w: 640, h: 480, rgb: new Uint8Array(q) }, await sight.look(blank), "living", "contemporary"), null, "a blank picture is not a room");
});
