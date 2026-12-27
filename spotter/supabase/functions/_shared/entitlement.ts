/** Reads the truth from RevenueCat instead of trusting webhook payloads, so late or duplicate events are harmless. */
export interface Entitlement { is_pro: boolean; expires_at: string | null; product_id: string | null }

export function parseSubscriber(body: any, now = Date.now()): Entitlement {
  const pro = body?.subscriber?.entitlements?.pro;
  if (!pro) return { is_pro: false, expires_at: null, product_id: null };
  const until = pro.grace_period_expires_date ?? pro.expires_date;
  const lapsed = until !== null && until !== undefined && Date.parse(until) <= now;
  return { is_pro: !lapsed, expires_at: until ?? null, product_id: pro.product_identifier ?? null };
}

export async function fetchEntitlement(userId: string, secret: string, f: typeof fetch = fetch): Promise<Entitlement> {
  const res = await f(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, { headers: { Authorization: `Bearer ${secret}` } });
  if (!res.ok) throw new Error(`RevenueCat responded ${res.status}`);
  return parseSubscriber(await res.json());
}

export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const hash = (s: string) => crypto.subtle.digest('SHA-256', enc.encode(s));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i]! ^ v[i]!;
  return diff === 0;
}
