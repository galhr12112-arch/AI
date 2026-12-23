# Business plan

## Offer

| Plan | Suppliers | Monthly, before VAT | Annual |
|---|---|---|---|
| צוות | 40 | ₪390 | ₪3,900 |
| עסק | 150 | ₪890 | ₪8,900 |
| ארגון | 500 | ₪1,890 | ₪18,900 |

The middle plan costs about ₪6 per supplier per month. The comparison is the hours of an office employee, not other software. 14-day trial, no card, no automatic charge.

## What it takes

These are arithmetic, not forecasts.

| Monthly revenue before VAT | Customers needed at ₪890 |
|---|---|
| ₪10,000 | 12 |
| ₪30,000 | 34 |
| ₪50,000 | 57 |

Variable cost is mainly AI reading. Assuming about $0.05–0.15 per document (an estimate, to be replaced by the measured figure in `/admin/system`) and three documents per supplier a year, a 150-supplier customer costs roughly $25–70 a year. Card fees come on top. Fixed costs are hosting, mail and a domain, plus an accountant and a one-time legal review.

## Getting customers without the owner's time

1. **Search.** Public code dictionary, certificate checker, requirements generator and guides answer questions people already search for. Search takes months to work.
2. **The product itself.** Every request reaches a supplier and usually an insurance agent, who sees the service at work. No marketing is sent to them.
3. **Partners.** Insurance consultants and agents, accountants, and contractor associations: `/partners`. Needs a short conversation per partner, so it is the one channel that benefits from the owner.
4. **Directories.** Google Business Profile, Israeli software directories, Capterra/G2 once there is a public address.

Unsolicited marketing mail is not used: Israeli law generally requires prior consent.

## Decide with evidence

- After 200 visitors: fewer than 5 sign-ups means the message is wrong.
- After 20 trials: fewer than 3 paying means price or product is wrong. Call those who left.
- If more than 30% of documents need manual review, fix reading quality before spending on growth.

## Main risks

- A wrong "valid" result. Reduced by the double check, by keeping the decision in code, and by terms a lawyer must review. Professional and cyber liability insurance should be considered.
- A competitor with association distribution. Partnerships matter more than features.
- The official form changes. Codes and rules are data in `src/domain/codes.ts`.
