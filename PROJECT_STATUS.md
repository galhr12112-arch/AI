# Project status: Tikunet

Updated 2026-12-29. **Built and tested, not deployed. No customers and no revenue yet.**

The product is in `tikunet/`. The rest of this repository is the earlier Forkcast app, which was not changed.

| Stage | State |
|---|---|
| 1. Market research | Done: `tikunet/docs/01-market-research.md` |
| 2–3. Business model, architecture | Done: `tikunet/docs/02-business-model.md` |
| 4. Product | Done: scanner, reports, quotes, approval by link, statement draft, accounts, support, admin |
| 5. Automation | Works with templates and FAQ. AI and e-mail are written but have never run live |
| 6. Payments | Manual confirmation works. Webhook tested with our own signed requests, no processor connected |
| 7. Testing and security | Done, results below |
| 8. Deployment | Image and blueprint ready. Waiting for hosting and database accounts |
| 9. Customer acquisition | Drafting and approval work. Nothing has been sent |
| 10. Launch | Not started |

## Tested

- Unit, API and network-isolation tests, also on real PostgreSQL 16
- Whole customer journey in a browser: free scan, sign-up, order, payment confirmation, 3-page scan, quote, approval by the client
- Automatic accessibility checks and sideways-scroll checks on the main public, customer and admin pages, at phone and computer width
- Encrypted backup, and restore into another PostgreSQL database
- The production image inside 512MB: two public sites scanned, peak 356MB

## Not tested

- Render, Neon, Brevo, Claude and Gemini with real accounts
- A real payment, or any payment processor
- The scheduled GitHub jobs (they run only from the default branch)
- Many scans at the same time (they wait in line, one at a time)
- Screen readers and people with disabilities using the site

## Known limits

- An automatic scan finds only part of the faults and never certifies a site.
- Sites that block automated visitors cannot be scanned.
- Chromium's own sandbox is off where the host does not allow it, as in the tested image. The container is then the only boundary between a hostile page and the server's keys.
- Many wrong passwords for one address lock sign-in for that address for 15 minutes.
