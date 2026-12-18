// Packaged-food lookup by barcode, using the free Open Food Facts database
// (https://world.openfoodfacts.org, data under the Open Database License).

export interface BarcodeFood {
  id: string;
  name: string;
  category: string;
  brand: string;
  per100: { kcal: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number; sodium: number };
  serving: { label: string; grams: number };
  /** true when the product lists no serving size and 100 g is used instead. */
  servingIsDefault: boolean;
}

type FetchLike = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class BarcodeError extends Error {
  constructor(
    public readonly status: number,
    public readonly userMessage: string,
  ) {
    super(userMessage);
  }
}

export function isValidBarcode(code: string): boolean {
  return /^\d{8,14}$/.test(code);
}

const FIELDS = ["product_name", "product_name_en", "product_name_he", "generic_name", "brands", "serving_size", "serving_quantity", "nutriments"].join(",");

type Nutriments = Record<string, unknown>;

function n(v: unknown): number | null {
  const x = typeof v === "string" ? Number(v) : v;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
}

/** Turns an Open Food Facts product into a food with values per 100 g. Returns null without usable calories. */
export function parseProduct(code: string, product: Record<string, unknown>): BarcodeFood | null {
  const nut = (product.nutriments ?? {}) as Nutriments;
  const kcal = n(nut["energy-kcal_100g"]) ?? (n(nut["energy-kj_100g"]) !== null ? n(nut["energy-kj_100g"])! / 4.184 : null) ?? (n(nut["energy_100g"]) !== null ? n(nut["energy_100g"])! / 4.184 : null);
  if (kcal === null || kcal > 1000) return null;
  const r1 = (x: number | null) => Math.round((x ?? 0) * 10) / 10;
  const sodiumG = n(nut["sodium_100g"]) ?? (n(nut["salt_100g"]) !== null ? n(nut["salt_100g"])! / 2.5 : null);
  const name =
    [product.product_name, product.product_name_en, product.product_name_he, product.generic_name]
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .find((s) => s.length > 0) ?? "";
  const brand = typeof product.brands === "string" ? product.brands.split(",")[0].trim() : "";
  const servingGrams = n(product.serving_quantity);
  const servingLabel = typeof product.serving_size === "string" ? product.serving_size.trim() : "";
  const hasServing = servingGrams !== null && servingGrams > 0 && servingGrams <= 2000;
  return {
    id: `barcode:${code}`,
    name: (name || (brand ? `${brand} product` : `Product ${code}`)).slice(0, 120),
    category: "Packaged",
    brand: brand.slice(0, 80),
    per100: {
      kcal: Math.round(kcal),
      protein: r1(n(nut["proteins_100g"])),
      carbs: r1(n(nut["carbohydrates_100g"])),
      fat: r1(n(nut["fat_100g"])),
      fiber: r1(n(nut["fiber_100g"])),
      sugar: r1(n(nut["sugars_100g"])),
      sodium: Math.round((sodiumG ?? 0) * 1000),
    },
    serving: hasServing ? { label: (servingLabel || `${servingGrams} g`).slice(0, 60), grams: servingGrams! } : { label: "100 g", grams: 100 },
    servingIsDefault: !hasServing,
  };
}

export class BarcodeLookup {
  private cache = new Map<string, { at: number; food: BarcodeFood | null }>();
  constructor(
    private fetchImpl: FetchLike = fetch as unknown as FetchLike,
    private ttlMs = 24 * 60 * 60 * 1000,
  ) {}

  async lookup(code: string): Promise<BarcodeFood | null> {
    if (!isValidBarcode(code)) throw new BarcodeError(400, "That doesn't look like a barcode number.");
    const found = await this.lookupOne(code);
    // A 12-digit UPC-A code is often stored as the 13-digit EAN with a leading zero.
    if (!found && code.length === 12) return this.lookupOne(`0${code}`);
    return found;
  }

  private async lookupOne(code: string): Promise<BarcodeFood | null> {
    const hit = this.cache.get(code);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.food;

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`, {
        headers: { "User-Agent": "Forkcast/1.0 (food tracking app)", Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BarcodeError(502, "Couldn't reach the product database. Try again in a moment.");
    }
    if (res.status === 404) return this.remember(code, null);
    if (res.status === 429) throw new BarcodeError(503, "The product database is busy. Try again in a minute.");
    if (!res.ok) throw new BarcodeError(502, "The product database had a problem. Try again in a moment.");
    const data = (await res.json().catch(() => null)) as { status?: number; product?: Record<string, unknown> } | null;
    if (!data || data.status !== 1 || !data.product) return this.remember(code, null);
    return this.remember(code, parseProduct(code, data.product));
  }

  private remember(code: string, food: BarcodeFood | null) {
    if (this.cache.size > 5000) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(code, { at: Date.now(), food });
    return food;
  }
}
