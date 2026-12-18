// Stand-in for the Open Food Facts API used ONLY by automated end-to-end tests.
import { BarcodeLookup } from "../server/barcode.js";

const PRODUCTS: Record<string, Record<string, unknown>> = {
  "5901234123457": {
    product_name: "Protein yogurt, vanilla",
    brands: "Test Dairy",
    serving_size: "1 pot (200 g)",
    serving_quantity: 200,
    nutriments: { "energy-kcal_100g": 66, proteins_100g: 10, carbohydrates_100g: 5.5, fat_100g: 0.2, sugars_100g: 5, salt_100g: 0.1 },
  },
};

export function fixtureBarcodeLookup() {
  return new BarcodeLookup(async (url) => {
    const code = /product\/(\d+)\.json/.exec(url)?.[1] ?? "";
    const product = PRODUCTS[code];
    return product
      ? { ok: true, status: 200, json: async () => ({ status: 1, product }) }
      : { ok: false, status: 404, json: async () => ({ status: 0 }) };
  });
}
