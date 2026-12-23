import type { StyleId } from "../../../shared/catalog";
/** Drawn with Roomify's own 3D engine (viewer/render-assets.mjs). */
export const RENDERS: Record<StyleId | "before" | "after", number> = {
  before: require("../../assets/renders/before.jpg"), after: require("../../assets/renders/after.jpg"),
  "modern-luxury": require("../../assets/renders/modern-luxury.jpg"), minimalist: require("../../assets/renders/minimalist.jpg"), scandinavian: require("../../assets/renders/scandinavian.jpg"),
  gaming: require("../../assets/renders/gaming.jpg"), futuristic: require("../../assets/renders/futuristic.jpg"), industrial: require("../../assets/renders/industrial.jpg"), cozy: require("../../assets/renders/cozy.jpg"),
  japanese: require("../../assets/renders/japanese.jpg"), "luxury-hotel": require("../../assets/renders/luxury-hotel.jpg"), contemporary: require("../../assets/renders/contemporary.jpg"),
};
