import Stripe from "stripe";
import type { DB } from "./db.js";

export interface BillingConfig {
  secretKey: string;
  webhookSecret: string;
  priceMonthly: string;
  priceYearly: string;
  appUrl: string;
  trialDays: number;
}

export interface UserBillingRow {
  id: number;
  email: string;
  stripe_customer_id: string | null;
  sub_id: string | null;
  sub_status: string | null;
  sub_interval: string | null;
  sub_period_end: number | null;
  sub_trial_end: number | null;
  sub_cancel_at_period_end: number;
  has_trialed: number;
}

export const PRO_STATUSES = new Set(["active", "trialing"]);

export function isPro(u: Pick<UserBillingRow, "sub_status">): boolean {
  return !!u.sub_status && PRO_STATUSES.has(u.sub_status);
}

export function billingSummary(u: UserBillingRow) {
  return {
    pro: isPro(u),
    status: u.sub_status,
    interval: u.sub_interval,
    periodEnd: u.sub_period_end ? new Date(u.sub_period_end * 1000).toISOString() : null,
    trialEnd: u.sub_trial_end ? new Date(u.sub_trial_end * 1000).toISOString() : null,
    cancelAtPeriodEnd: !!u.sub_cancel_at_period_end,
    trialAvailable: !u.has_trialed,
    hasCustomer: !!u.stripe_customer_id,
  };
}

/** Reads the billing period end across Stripe API versions (moved to items in 2025). */
function periodEnd(sub: Stripe.Subscription): number | null {
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  if (typeof legacy === "number") return legacy;
  const item = sub.items?.data?.[0] as unknown as { current_period_end?: number } | undefined;
  return typeof item?.current_period_end === "number" ? item.current_period_end : null;
}

export function applySubscription(db: DB, sub: Stripe.Subscription) {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  let user = db.prepare("SELECT id FROM users WHERE stripe_customer_id = ?").get(customerId) as { id: number } | undefined;
  if (!user && sub.metadata?.user_id) {
    user = db.prepare("SELECT id FROM users WHERE id = ?").get(Number(sub.metadata.user_id)) as { id: number } | undefined;
    if (user) db.prepare("UPDATE users SET stripe_customer_id = ? WHERE id = ?").run(customerId, user.id);
  }
  if (!user) return false;
  const interval = sub.items?.data?.[0]?.price?.recurring?.interval ?? null;
  db.prepare(
    `UPDATE users SET sub_id = ?, sub_status = ?, sub_interval = ?, sub_period_end = ?, sub_trial_end = ?,
     sub_cancel_at_period_end = ?, has_trialed = CASE WHEN ? IS NOT NULL THEN 1 ELSE has_trialed END WHERE id = ?`,
  ).run(
    sub.id,
    sub.status,
    interval,
    periodEnd(sub),
    sub.trial_end ?? null,
    sub.cancel_at_period_end ? 1 : 0,
    sub.trial_end ?? null,
    user.id,
  );
  return true;
}

export class Billing {
  readonly stripe: Stripe;
  constructor(
    private db: DB,
    readonly config: BillingConfig,
    stripe?: Stripe,
  ) {
    this.stripe = stripe ?? new Stripe(config.secretKey, { maxNetworkRetries: 2 });
  }

  private user(userId: number): UserBillingRow {
    return this.db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as unknown as UserBillingRow;
  }

  private async ensureCustomer(u: UserBillingRow): Promise<string> {
    if (u.stripe_customer_id) return u.stripe_customer_id;
    const customer = await this.stripe.customers.create({ email: u.email, metadata: { user_id: String(u.id) } });
    this.db.prepare("UPDATE users SET stripe_customer_id = ? WHERE id = ?").run(customer.id, u.id);
    return customer.id;
  }

  async createCheckout(userId: number, interval: "month" | "year"): Promise<string> {
    const u = this.user(userId);
    if (isPro(u)) throw new Error("already_subscribed");
    const customer = await this.ensureCustomer(u);
    const trial = !u.has_trialed && this.config.trialDays > 0;
    const session = await this.stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: String(userId),
      line_items: [{ price: interval === "year" ? this.config.priceYearly : this.config.priceMonthly, quantity: 1 }],
      allow_promotion_codes: true,
      // A free trial needs no card. If no card is added by the end, the
      // subscription simply cancels: nobody gets surprise-charged.
      payment_method_collection: trial ? "if_required" : "always",
      subscription_data: {
        metadata: { user_id: String(userId) },
        ...(trial
          ? { trial_period_days: this.config.trialDays, trial_settings: { end_behavior: { missing_payment_method: "cancel" } } }
          : {}),
      },
      success_url: `${this.config.appUrl}/?checkout=success`,
      cancel_url: `${this.config.appUrl}/?checkout=cancel`,
    });
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return session.url;
  }

  async createPortal(userId: number): Promise<string> {
    const u = this.user(userId);
    const customer = await this.ensureCustomer(u);
    const session = await this.stripe.billingPortal.sessions.create({ customer, return_url: `${this.config.appUrl}/?tab=settings` });
    return session.url;
  }

  /** Pulls the latest subscription state from Stripe (used after redirect back from checkout). */
  async sync(userId: number) {
    const u = this.user(userId);
    if (!u.stripe_customer_id) return;
    const subs = await this.stripe.subscriptions.list({ customer: u.stripe_customer_id, status: "all", limit: 5 });
    const best = subs.data.find((s) => PRO_STATUSES.has(s.status)) ?? subs.data[0];
    if (best) applySubscription(this.db, best);
  }

  async handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<{ handled: boolean; type: string }> {
    if (!signature) throw new Error("missing signature");
    const event = this.stripe.webhooks.constructEvent(rawBody, signature, this.config.webhookSecret);
    const seen = this.db.prepare("SELECT id FROM webhook_events WHERE id = ?").get(event.id);
    if (seen) return { handled: false, type: event.type };
    let handled = false;
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed":
        handled = applySubscription(this.db, event.data.object);
        break;
      case "checkout.session.completed": {
        const s = event.data.object;
        if (s.mode === "subscription" && s.subscription) {
          const sub = typeof s.subscription === "string" ? await this.stripe.subscriptions.retrieve(s.subscription) : s.subscription;
          handled = applySubscription(this.db, sub);
        }
        break;
      }
    }
    this.db.prepare("INSERT OR IGNORE INTO webhook_events (id) VALUES (?)").run(event.id);
    return { handled, type: event.type };
  }
}
