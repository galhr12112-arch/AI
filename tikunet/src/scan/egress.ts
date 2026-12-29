/**
 * All browser traffic leaves through this local proxy. It resolves each host itself, refuses
 * private and reserved addresses, and connects to the exact address it checked. That covers
 * redirects, sub-resources and DNS answers that change between check and use.
 */
import http from "node:http";
import net from "node:net";
import { lookup } from "node:dns/promises";
import { config } from "../config.ts";

const bad = new net.BlockList();
for (const [a, p] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) bad.addSubnet(a, p, "ipv4");

export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !bad.check(ip, "ipv4");
  if (!net.isIPv6(ip)) return false;
  // Only global unicast 2000::/3, minus ranges that embed or tunnel to other addresses.
  const first = parseInt(ip.split(":")[0] || "0", 16);
  if (first < 0x2000 || first > 0x3fff) return false;
  const second = parseInt(ip.split(":")[1] || "0", 16);
  return !(first === 0x2002 || (first === 0x2001 && (second < 0x200 || second === 0xdb8)));
}

export class BlockedError extends Error {}

export async function resolvePublic(host: string): Promise<string> {
  host = host.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (config.allowPrivateScan || isPublicAddress(host)) return host;
    throw new BlockedError("private address");
  }
  const all = await lookup(host, { all: true });
  if (!config.allowPrivateScan && all.some((a) => !isPublicAddress(a.address))) throw new BlockedError("private address");
  return (all.find((a) => a.family === 4) ?? all[0]).address;
}

async function open(host: string, port: number): Promise<net.Socket> {
  if (!config.allowPrivateScan && port !== 80 && port !== 443) throw new BlockedError("port not allowed");
  if (config.upstreamProxy && !/^(localhost|127\.|\[?::1)/.test(host)) {
    // Development behind a corporate proxy: names may not resolve here, literal addresses are still checked.
    if (net.isIP(host.replace(/^\[|\]$/g, ""))) await resolvePublic(host);
    const u = new URL(config.upstreamProxy);
    return new Promise((ok, fail) => {
      const headers: Record<string, string> = u.username ? { "proxy-authorization": "Basic " + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64") } : {};
      const r = http.request({ host: u.hostname, port: u.port, method: "CONNECT", path: `${host}:${port}`, headers });
      r.on("connect", (res, s) => (res.statusCode === 200 ? ok(s) : (s.destroy(), fail(new Error(`upstream ${res.statusCode}`)))));
      r.on("error", fail).end();
    });
  }
  const ip = await resolvePublic(host);
  return new Promise((ok, fail) => {
    const s = net.connect({ host: ip, port });
    s.setTimeout(15_000, () => s.destroy(new Error("connect timeout")));
    s.once("connect", () => { s.setTimeout(60_000, () => s.destroy()); ok(s); });
    s.once("error", fail);
  });
}

export async function startEgress(): Promise<{ url: string; close(): void }> {
  const sockets = new Set<net.Socket>();
  const track = (s: net.Socket) => { sockets.add(s); s.on("close", () => sockets.delete(s)); s.on("error", () => s.destroy()); };
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url ?? "");
      if (u.protocol !== "http:") throw new BlockedError("scheme");
      const port = Number(u.port || 80);
      const s = await open(u.hostname, port);
      track(s);
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: u.host, connection: "close" };
      delete headers["proxy-connection"];
      const out = http.request({ createConnection: () => s, method: req.method, path: u.pathname + u.search, headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      out.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(out);
    } catch (e) { res.writeHead(e instanceof BlockedError ? 403 : 502); res.end(); }
  });
  server.on("connection", track);
  server.on("connect", async (req, client: net.Socket, head) => {
    client.on("error", () => client.destroy());
    try {
      const m = /^(.*):(\d+)$/.exec(req.url ?? "");
      if (!m) throw new Error("bad target");
      const s = await open(m[1], Number(m[2]));
      track(s);
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      if (head.length) s.write(head);
      s.pipe(client); client.pipe(s);
      s.on("close", () => client.destroy()); client.on("close", () => s.destroy());
    } catch (e) { client.end(`HTTP/1.1 ${e instanceof BlockedError ? 403 : 502} X\r\n\r\n`); }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`, close() { server.close(); for (const s of sockets) s.destroy(); } };
}
