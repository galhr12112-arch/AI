import { Linking, Platform } from 'react-native';
import Purchases, { INTRO_ELIGIBILITY_STATUS, PURCHASES_ERROR_CODE, type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';
import { ENV } from '@/config';
import type { Offer, PurchasesService } from './purchases.types';

const key = Platform.OS === 'ios' ? ENV.revenueCatIos : ENV.revenueCatAndroid;
const pro = (i: CustomerInfo) => !!i.entitlements.active['pro'];
let ready = false;

const toOffer = async (id: Offer['id'], p: PurchasesPackage): Promise<Offer> => {
  let trial: string | null = null;
  const intro = p.product.introPrice;
  if (intro && intro.price === 0) {
    // Only promise a trial to people Apple says are eligible for one.
    const e = Platform.OS === 'ios' ? (await Purchases.checkTrialOrIntroductoryPriceEligibility([p.product.identifier]))[p.product.identifier]?.status : INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
    if (e === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE) {
      const n = intro.periodNumberOfUnits * (intro.cycles || 1);
      trial = `${n} ${intro.periodUnit.toLowerCase()}${n === 1 ? '' : 's'}`;
    }
  }
  return { id, price: p.product.priceString, perMonth: id === 'yearly' ? p.product.pricePerMonthString ?? null : null, trial, raw: p };
};

export const purchases: PurchasesService = {
  available: !!key,
  async init(onChange) {
    if (!key || ready) return;
    Purchases.configure({ apiKey: key });
    ready = true;
    Purchases.addCustomerInfoUpdateListener((i) => onChange(pro(i)));
    onChange(pro(await Purchases.getCustomerInfo()));
  },
  async identify(userId) {
    if (!ready) return;
    if (userId) await Purchases.logIn(userId);
    else if (!(await Purchases.isAnonymous())) await Purchases.logOut();
  },
  async offers() {
    if (!ready) return [];
    const cur = (await Purchases.getOfferings()).current;
    const out: Offer[] = [];
    if (cur?.annual) out.push(await toOffer('yearly', cur.annual));
    if (cur?.monthly) out.push(await toOffer('monthly', cur.monthly));
    return out;
  },
  async purchase(o) {
    try {
      const { customerInfo } = await Purchases.purchasePackage(o.raw as PurchasesPackage);
      return pro(customerInfo) ? 'purchased' : 'pending';
    } catch (e: any) {
      if (e?.userCancelled) return 'cancelled';
      if (e?.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return 'pending';
      throw e;
    }
  },
  async restore() { return ready ? pro(await Purchases.restorePurchases()) : false; },
  async manage() {
    if (Platform.OS === 'ios') await Linking.openURL('https://apps.apple.com/account/subscriptions');
    else await Linking.openURL('https://play.google.com/store/account/subscriptions');
  },
};
