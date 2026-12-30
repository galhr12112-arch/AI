# TODO

## Account owner
- [ ] Settle the tax file and who legally holds the business, bank and hosting accounts
- [ ] Open Neon and Render accounts and deploy (steps in `tikunet/README.md`)
- [ ] Fill in seller and payment details in `/admin/settings`
- [ ] Ask the bank or Bit whether the account may receive business payments
- [ ] Have terms, privacy, accessibility statement and first outreach message checked by a lawyer
- [ ] Make the repository private if nightly backups should run from GitHub
- [ ] Merge to the default branch so the scheduled jobs start
- [ ] Approve and send the first 10 messages

## After deployment
- [ ] Check the live site: free scan, sign-up, order, scheduled job, backup
- [ ] Check that rate limits see real visitor addresses behind Render's proxy
- [ ] Connect Brevo, then test sign-in reset and owner alerts
- [ ] Connect AI, then read its first answers before trusting them
- [ ] Make one small real payment, confirm it and refund it

## Product
- [ ] Two-step sign-in for the owner
- [ ] Test with a screen reader
- [ ] Adapter for the chosen payment processor
- [ ] Domain name
- [ ] Run the browser as a separate user, away from the server's keys
- [ ] After 40 contacts without an order, change the offer
