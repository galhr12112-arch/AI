import "./helpers.ts";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
process.env.ALLOW_PRIVATE_SCAN = ""; // production behaviour; this file runs in its own process
const { startEgress } = await import("../src/scan/egress.ts"), { scanSite } = await import("../src/scan/scanner.ts");

test("the scanner's way out cannot reach this machine or its network", async () => {
  let hits = 0;
  const inside = http.createServer((_q, r) => { hits++; r.end("secret"); }).listen(0, "127.0.0.1"); await new Promise((ok) => inside.once("listening", ok));
  const port = (inside.address() as AddressInfo).port, e = await startEgress(), out = new URL(e.url);
  const plain = (target: string) => new Promise<number>((ok) => http.get({ host: out.hostname, port: out.port, path: target, headers: { host: new URL(target).host } }, (r) => { r.resume(); ok(r.statusCode!); }).on("error", () => ok(0)));
  const tunnel = (hostport: string) => new Promise<string>((ok) => { const s = net.connect(Number(out.port), out.hostname, () => s.write(`CONNECT ${hostport} HTTP/1.1\r\nHost: ${hostport}\r\n\r\n`)); s.once("data", (d) => { ok(d.toString().split("\r\n")[0]); s.destroy(); }); s.once("close", () => ok("")); s.once("error", () => ok("")); });
  for (const h of ["127.0.0.1", "localhost", "[::1]", "2130706433", "169.254.169.254", "[::ffff:127.0.0.1]"]) {
    const code = await plain(`http://${h}:${port}/`); assert.ok(code === 0 || code >= 400, `${h} gave ${code}`);
    assert.doesNotMatch(await tunnel(`${h}:${port}`), / 200/, h);
    // Port 80 is allowed, so here only the address rule can refuse (403), not a failed connection (502).
    assert.equal(await plain(`http://${h}/`), 403, h); assert.match(await tunnel(`${h}:80`), / 403/, h);
  }
  await assert.rejects(scanSite(`http://127.0.0.1:${port}/`, 1)); await assert.rejects(scanSite(`http://localhost:${port}/`, 1));
  assert.equal(hits, 0); e.close?.(); inside.close();
});
