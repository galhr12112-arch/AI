# Payments

The site never collects card details and never decides by itself that an order was paid.

| Method | Status here | What it needs |
|---|---|---|
| Bank transfer | Built and tested with test data | Bank details in `/admin/settings`. The owner looks at the bank account and confirms the exact amount in `/admin/orders`. |
| Bit | Same manual flow | An account whose terms allow business payments. A private Bit account may not. We could not verify Bit's own wording, so ask the bank or Bit first. |
| Payment link from a processor | Link is shown on the order. Confirmation is manual, or automatic through the webhook below | A business account with the processor (for example Grow/Meshulam or Cardcom). No processor account has been connected or tested. |

The tax file, bank account and processor account must belong to the legal account holder, who must meet each provider's age and identity rules. Never open one with someone else's details. Buyers need a legal receipt for every payment; issue it from the business's invoicing tool.

## Confirmation webhook

`POST /webhooks/payment`, enabled when `PAYMENT_WEBHOOK_SECRET` is set.

- `x-timestamp`: unix seconds, at most 5 minutes old
- `x-signature`: hex HMAC-SHA256 of `timestamp + "." + body` with the secret
- body: `{"transaction_id":"T1","order_ref":"TKXXXXXX","amount":119,"currency":"ILS","status":"paid"}`

This is our own format, not a processor's. A processor's notice has to be checked against the processor and re-signed by a small adapter, which is written once a processor is chosen.

A wrong signature, an old timestamp, a different amount, an unknown order or a transaction already used for another order is refused and logged. The same notice twice credits once.

## Refunds

Return the money at the bank first, then record it in `/admin/orders`. Only unused projects are taken back, and revenue drops by the matching share.
