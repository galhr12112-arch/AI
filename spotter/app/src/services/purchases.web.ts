import type { PurchasesService } from './purchases.types';
/** The web build exists for development and testing. It has no store, and it never pretends to sell anything. */
export const purchases: PurchasesService = {
  available: false, async init() {}, async identify() {}, async offers() { return []; },
  async purchase() { throw new Error('Purchases need the App Store build.'); }, async restore() { return false; },
  async manage() { window.open('https://apps.apple.com/account/subscriptions', '_blank', 'noopener'); },
};
