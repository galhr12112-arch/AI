export interface Offer { id: 'monthly' | 'yearly'; price: string; perMonth: string | null; trial: string | null; raw: unknown }
export type PurchaseResult = 'purchased' | 'cancelled' | 'pending';
export interface PurchasesService {
  /** False when this build has no store connection. The UI must say so rather than pretend. */
  available: boolean;
  init(onChange: (pro: boolean) => void): Promise<void>;
  identify(userId: string | null): Promise<void>;
  offers(): Promise<Offer[]>;
  purchase(o: Offer): Promise<PurchaseResult>;
  restore(): Promise<boolean>;
  manage(): Promise<void>;
}
