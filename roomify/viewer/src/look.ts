import type { FloorId, StyleId } from "../../shared/catalog";

/** How each style looks in 3D. "plain" is the undecorated "before" room used in the intro. */
export interface Look {
  id?: string;
  wall: string;
  accentWall: string;
  treatment: "plain" | "flute" | "panel" | "slat" | "brick" | "concrete" | "padded" | "shoji" | "seam";
  floor: FloorId;
  wood: string;
  fabric: string;
  fabric2: string;
  textile: string; // bedding, linen
  metal: string;
  metalRough: number;
  accent: string;
  stone: string;
  stoneKind: "marble" | "concrete" | "plain";
  round: number; // 0 square .. 1 very round
  legs: "tapered" | "metal" | "plinth" | "none";
  bed: "tufted" | "plain" | "wood" | "platform" | "frame";
  pendant: "globe" | "paper" | "cone" | "bulbs" | "ring" | "cluster" | "bare";
  rug: { color: string; color2: string; kind: "plain" | "border" | "lines" | "abstract" | "knit"; shape: "rect" | "round" };
  art: "abstract" | "line" | "arch" | "neon" | "photo" | "none";
  led: string | null;
  led2?: string;
  curtain: string | null;
  plants: number;
  cove: boolean;
}

const base: Look = {
  wall: "#e9e5de", accentWall: "#e9e5de", treatment: "plain", floor: "oak", wood: "#9a6b43", fabric: "#c9c2b6", fabric2: "#8d8578",
  textile: "#f4f1ea", metal: "#2a2a2c", metalRough: 0.4, accent: "#b5673f", stone: "#ecebe8", stoneKind: "marble", round: 0.5, legs: "tapered",
  bed: "plain", pendant: "globe", rug: { color: "#d9d3c7", color2: "#b9b0a0", kind: "plain", shape: "rect" }, art: "abstract", led: null,
  curtain: "#efebe3", plants: 1, cove: false,
};

export const LOOKS: Record<StyleId | "plain", Look> = {
  "modern-luxury": { ...base, wall: "#d8d0c4", accentWall: "#5b3d29", treatment: "flute", floor: "herringbone", wood: "#5b3d29", fabric: "#e6ded0", fabric2: "#54624f",
    textile: "#f3eee4", metal: "#b98f4e", metalRough: 0.28, accent: "#54624f", round: 0.75, legs: "metal", bed: "tufted", pendant: "cluster",
    rug: { color: "#e3dccf", color2: "#c5b9a5", kind: "border", shape: "rect" }, led: "#ffcf8f", curtain: "#d5c9b6", plants: 1, cove: true },
  minimalist: { ...base, wall: "#f0efec", accentWall: "#e4e2dd", floor: "pale-oak", wood: "#cbb393", fabric: "#d9d7d2", fabric2: "#a9a7a1", textile: "#f7f6f3", metal: "#1e1e1f",
    accent: "#3b3b3a", stoneKind: "plain", stone: "#e8e6e1", round: 0.35, legs: "plinth", bed: "platform", pendant: "ring", rug: { color: "#dddad4", color2: "#dddad4", kind: "plain", shape: "rect" },
    art: "line", curtain: "#f4f3f0", plants: 0 },
  scandinavian: { ...base, wall: "#f2f1ed", accentWall: "#bfc8bb", floor: "pale-oak", wood: "#d3ae7f", fabric: "#b9bfb8", fabric2: "#7c8c7b", textile: "#f8f6f1", metal: "#2f3130",
    accent: "#d59a4b", stoneKind: "plain", stone: "#f0eeea", round: 0.55, legs: "tapered", bed: "wood", pendant: "cone", rug: { color: "#efece5", color2: "#8b938c", kind: "lines", shape: "rect" },
    art: "arch", curtain: "#fbfaf7", plants: 2 },
  gaming: { ...base, wall: "#2a2c35", accentWall: "#1c1d25", treatment: "panel", floor: "walnut", wood: "#26262b", fabric: "#34363f", fabric2: "#6a4be0", textile: "#3b3d48", metal: "#17181b",
    accent: "#7a5cff", stoneKind: "plain", stone: "#1f2026", round: 0.25, legs: "metal", bed: "platform", pendant: "ring", rug: { color: "#24262f", color2: "#6a4be0", kind: "abstract", shape: "rect" },
    art: "neon", led: "#8a5cff", led2: "#22d3ff", curtain: "#23242c", plants: 0, cove: true },
  futuristic: { ...base, wall: "#eef1f4", accentWall: "#dfe5ea", treatment: "seam", floor: "gloss", wood: "#e4e8ec", fabric: "#f0f2f4", fabric2: "#9fb2c4", textile: "#ffffff", metal: "#c9d1d8",
    metalRough: 0.12, accent: "#3ea6ff", stoneKind: "plain", stone: "#f6f8fa", round: 1, legs: "none", bed: "platform", pendant: "ring", rug: { color: "#dbe2e8", color2: "#b9c6d1", kind: "border", shape: "round" },
    art: "none", led: "#8fd3ff", curtain: null, plants: 0, cove: true },
  industrial: { ...base, wall: "#b9b4ad", accentWall: "#9a5a44", treatment: "brick", floor: "concrete", wood: "#7b5636", fabric: "#8f5630", fabric2: "#3f4246", textile: "#d8d3ca", metal: "#1b1b1c",
    accent: "#c8752f", stoneKind: "concrete", stone: "#9b9a97", round: 0.3, legs: "metal", bed: "frame", pendant: "bulbs", rug: { color: "#6d5f54", color2: "#2f2c2a", kind: "abstract", shape: "rect" },
    art: "photo", curtain: null, plants: 2 },
  cozy: { ...base, wall: "#e2c9ae", accentWall: "#b9744f", floor: "oak", wood: "#8a5a34", fabric: "#d9b48a", fabric2: "#96492f", textile: "#f3e6d3", metal: "#8c6a3f", accent: "#c98a2e",
    stoneKind: "plain", stone: "#d9c3a7", round: 0.85, legs: "tapered", bed: "wood", pendant: "paper", rug: { color: "#e9d6bb", color2: "#a4573a", kind: "knit", shape: "rect" }, art: "arch",
    led: "#ffbe73", curtain: "#ecd9bd", plants: 3 },
  japanese: { ...base, wall: "#e8e0d0", accentWall: "#ded3bd", treatment: "shoji", floor: "tatami", wood: "#b98d5b", fabric: "#d5cdbb", fabric2: "#5d6b5a", textile: "#f5f0e4", metal: "#2b2622", accent: "#5d6b5a",
    stoneKind: "concrete", stone: "#b8b2a5", round: 0.2, legs: "plinth", bed: "platform", pendant: "paper", rug: { color: "#d8cfb8", color2: "#8d8465", kind: "border", shape: "rect" }, art: "line",
    curtain: null, plants: 1 },
  "luxury-hotel": { ...base, wall: "#cfc6b8", accentWall: "#26324a", treatment: "padded", floor: "carpet", wood: "#4a3324", fabric: "#26324a", fabric2: "#c9ab7a", textile: "#ffffff", metal: "#c6a468",
    metalRough: 0.25, accent: "#c9ab7a", round: 0.6, legs: "metal", bed: "tufted", pendant: "globe", rug: { color: "#d9cdb8", color2: "#26324a", kind: "border", shape: "rect" }, led: "#ffd9a0",
    curtain: "#26324a", plants: 1, cove: true },
  contemporary: { ...base, wall: "#ece7df", accentWall: "#d9d2c6", floor: "oak", wood: "#a87848", fabric: "#c8492b", fabric2: "#e6ddcd", textile: "#f5f1e8", metal: "#232324", accent: "#2f4f8f", stone: "#e9e4da",
    round: 1, legs: "none", bed: "plain", pendant: "globe", rug: { color: "#efe8da", color2: "#2f4f8f", kind: "abstract", shape: "round" }, art: "abstract", curtain: "#f1ece2", plants: 1 },
  plain: { ...base, wall: "#cfc8b6", accentWall: "#cfc8b6", floor: "carpet", wood: "#a98a63", fabric: "#8d8a80", fabric2: "#6f6d66", textile: "#b9bcc0", accent: "#7d7a70", metal: "#8a8a88", stoneKind: "plain", stone: "#c9c5bb",
    round: 0.15, legs: "plinth", bed: "plain", pendant: "bare", rug: { color: "#a39d8f", color2: "#a39d8f", kind: "plain", shape: "rect" }, art: "none", curtain: null, plants: 0 },
};
LOOKS.plain.id = "plain";
