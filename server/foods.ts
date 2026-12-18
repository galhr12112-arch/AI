// Built-in reference foods. Values are per 100 g, rounded from USDA FoodData
// Central reference entries. Each food has one common serving.

export interface Food {
  id: string;
  name: string;
  category: string;
  per100: { kcal: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number; sodium: number };
  serving: { label: string; grams: number };
}

type Row = [string, string, number, number, number, number, number, number, number, string, number];

// name, category, kcal, protein, carbs, fat, fiber, sugar, sodium(mg), serving label, serving grams
const ROWS: Row[] = [
  ["Egg, whole, cooked", "Protein", 155, 12.6, 1.1, 10.6, 0, 1.1, 124, "1 large egg", 50],
  ["Egg white", "Protein", 52, 10.9, 0.7, 0.2, 0, 0.7, 166, "1 large white", 33],
  ["Chicken breast, grilled", "Protein", 165, 31, 0, 3.6, 0, 0, 74, "1 breast (172 g)", 172],
  ["Chicken thigh, roasted", "Protein", 209, 26, 0, 10.9, 0, 0, 95, "1 thigh (116 g)", 116],
  ["Ground beef 85% lean, cooked", "Protein", 250, 26, 0, 15, 0, 0, 72, "4 oz cooked (113 g)", 113],
  ["Steak, sirloin, grilled", "Protein", 206, 29, 0, 9.4, 0, 0, 56, "6 oz (170 g)", 170],
  ["Salmon, baked", "Protein", 206, 22, 0, 12.4, 0, 0, 61, "1 fillet (154 g)", 154],
  ["Tuna, canned in water", "Protein", 116, 25.5, 0, 0.8, 0, 0, 247, "1 can drained (142 g)", 142],
  ["Shrimp, cooked", "Protein", 99, 24, 0.2, 0.3, 0, 0, 111, "3 oz (85 g)", 85],
  ["Tofu, firm", "Protein", 144, 17.3, 2.8, 8.7, 2.3, 0.6, 14, "1/2 cup (126 g)", 126],
  ["Turkey breast, deli", "Protein", 104, 17, 4.2, 1.7, 0, 3.5, 1015, "3 slices (56 g)", 56],
  ["Bacon, cooked", "Protein", 541, 37, 1.4, 42, 0, 0, 1717, "3 slices (24 g)", 24],
  ["Pork chop, cooked", "Protein", 231, 25.7, 0, 13.6, 0, 0, 62, "1 chop (145 g)", 145],
  ["Whey protein powder", "Protein", 400, 80, 8, 6, 0, 4, 300, "1 scoop (30 g)", 30],
  ["Greek yogurt, plain nonfat", "Dairy", 59, 10.3, 3.6, 0.4, 0, 3.2, 36, "1 cup (227 g)", 227],
  ["Greek yogurt, plain 2%", "Dairy", 73, 9.9, 3.9, 1.9, 0, 3.6, 34, "1 cup (227 g)", 227],
  ["Milk, 2%", "Dairy", 50, 3.3, 4.8, 2, 0, 5.1, 47, "1 cup (244 g)", 244],
  ["Milk, whole", "Dairy", 61, 3.2, 4.8, 3.3, 0, 5.1, 43, "1 cup (244 g)", 244],
  ["Oat milk", "Dairy", 48, 0.8, 6.6, 2.1, 0.8, 3.3, 42, "1 cup (240 g)", 240],
  ["Cheddar cheese", "Dairy", 403, 24.9, 1.3, 33.1, 0, 0.5, 621, "1 slice (28 g)", 28],
  ["Mozzarella, part skim", "Dairy", 254, 24.3, 2.8, 15.9, 0, 1.1, 619, "1 oz (28 g)", 28],
  ["Cottage cheese, 2%", "Dairy", 84, 11, 4.3, 2.3, 0, 4, 308, "1/2 cup (113 g)", 113],
  ["Butter", "Fats", 717, 0.9, 0.1, 81, 0, 0.1, 11, "1 tbsp (14 g)", 14],
  ["Olive oil", "Fats", 884, 0, 0, 100, 0, 0, 2, "1 tbsp (13.5 g)", 13.5],
  ["Peanut butter", "Fats", 588, 25, 20, 50, 6, 9, 459, "2 tbsp (32 g)", 32],
  ["Almonds", "Fats", 579, 21, 22, 50, 12.5, 4.4, 1, "1 oz (28 g)", 28],
  ["Avocado", "Fats", 160, 2, 8.5, 14.7, 6.7, 0.7, 7, "1/2 avocado (68 g)", 68],
  ["Mayonnaise", "Fats", 680, 1, 0.6, 75, 0, 0.6, 635, "1 tbsp (14 g)", 14],
  ["White rice, cooked", "Grains", 130, 2.7, 28.2, 0.3, 0.4, 0.1, 1, "1 cup (158 g)", 158],
  ["Brown rice, cooked", "Grains", 123, 2.7, 25.6, 1, 1.6, 0.2, 4, "1 cup (195 g)", 195],
  ["Pasta, cooked", "Grains", 158, 5.8, 30.9, 0.9, 1.8, 0.6, 1, "1 cup (140 g)", 140],
  ["Oats, dry", "Grains", 379, 13.2, 67.7, 6.5, 10.1, 1, 6, "1/2 cup (40 g)", 40],
  ["Oatmeal, cooked with water", "Grains", 71, 2.5, 12, 1.5, 1.7, 0.3, 4, "1 cup (234 g)", 234],
  ["Bread, whole wheat", "Grains", 252, 12.4, 42.7, 3.5, 6, 4.4, 455, "1 slice (32 g)", 32],
  ["Bread, white", "Grains", 266, 7.6, 49.4, 3.3, 2.7, 5.7, 490, "1 slice (29 g)", 29],
  ["Bagel, plain", "Grains", 257, 10, 50.5, 1.6, 2.2, 5.1, 439, "1 bagel (105 g)", 105],
  ["Tortilla, flour", "Grains", 304, 8.1, 50.1, 7.6, 3.4, 2.6, 646, "1 medium (49 g)", 49],
  ["Quinoa, cooked", "Grains", 120, 4.4, 21.3, 1.9, 2.8, 0.9, 7, "1 cup (185 g)", 185],
  ["Granola", "Grains", 471, 10, 64, 20, 5.3, 20, 26, "1/2 cup (61 g)", 61],
  ["Cereal, corn flakes", "Grains", 357, 7.5, 84, 0.4, 3.3, 9.5, 729, "1 cup (28 g)", 28],
  ["Potato, baked", "Vegetables", 93, 2.5, 21.2, 0.1, 2.2, 1.2, 10, "1 medium (173 g)", 173],
  ["Sweet potato, baked", "Vegetables", 90, 2, 20.7, 0.2, 3.3, 6.5, 36, "1 medium (114 g)", 114],
  ["French fries", "Vegetables", 312, 3.4, 41, 15, 3.8, 0.3, 210, "medium serving (117 g)", 117],
  ["Broccoli, cooked", "Vegetables", 35, 2.4, 7.2, 0.4, 3.3, 1.4, 41, "1 cup (156 g)", 156],
  ["Spinach, raw", "Vegetables", 23, 2.9, 3.6, 0.4, 2.2, 0.4, 79, "2 cups (60 g)", 60],
  ["Mixed salad greens", "Vegetables", 17, 1.5, 3.3, 0.2, 2, 1, 28, "2 cups (85 g)", 85],
  ["Carrot, raw", "Vegetables", 41, 0.9, 9.6, 0.2, 2.8, 4.7, 69, "1 medium (61 g)", 61],
  ["Tomato", "Vegetables", 18, 0.9, 3.9, 0.2, 1.2, 2.6, 5, "1 medium (123 g)", 123],
  ["Cucumber", "Vegetables", 15, 0.7, 3.6, 0.1, 0.5, 1.7, 2, "1/2 cup sliced (52 g)", 52],
  ["Bell pepper", "Vegetables", 26, 1, 6, 0.3, 2.1, 4.2, 4, "1 medium (119 g)", 119],
  ["Green beans, cooked", "Vegetables", 35, 1.9, 7.9, 0.3, 3.2, 1.6, 1, "1 cup (125 g)", 125],
  ["Corn, sweet, cooked", "Vegetables", 96, 3.4, 21, 1.5, 2.4, 4.5, 1, "1 ear (103 g)", 103],
  ["Black beans, cooked", "Legumes", 132, 8.9, 23.7, 0.5, 8.7, 0.3, 1, "1/2 cup (86 g)", 86],
  ["Chickpeas, cooked", "Legumes", 164, 8.9, 27.4, 2.6, 7.6, 4.8, 7, "1/2 cup (82 g)", 82],
  ["Lentils, cooked", "Legumes", 116, 9, 20.1, 0.4, 7.9, 1.8, 2, "1/2 cup (99 g)", 99],
  ["Hummus", "Legumes", 166, 7.9, 14.3, 9.6, 6, 0.3, 379, "2 tbsp (30 g)", 30],
  ["Edamame", "Legumes", 121, 11.9, 8.9, 5.2, 5.2, 2.2, 6, "1 cup (155 g)", 155],
  ["Banana", "Fruit", 89, 1.1, 22.8, 0.3, 2.6, 12.2, 1, "1 medium (118 g)", 118],
  ["Apple", "Fruit", 52, 0.3, 13.8, 0.2, 2.4, 10.4, 1, "1 medium (182 g)", 182],
  ["Orange", "Fruit", 47, 0.9, 11.8, 0.1, 2.4, 9.4, 0, "1 medium (131 g)", 131],
  ["Strawberries", "Fruit", 32, 0.7, 7.7, 0.3, 2, 4.9, 1, "1 cup (152 g)", 152],
  ["Blueberries", "Fruit", 57, 0.7, 14.5, 0.3, 2.4, 10, 1, "1 cup (148 g)", 148],
  ["Grapes", "Fruit", 69, 0.7, 18.1, 0.2, 0.9, 15.5, 2, "1 cup (151 g)", 151],
  ["Mango", "Fruit", 60, 0.8, 15, 0.4, 1.6, 13.7, 1, "1 cup (165 g)", 165],
  ["Pineapple", "Fruit", 50, 0.5, 13.1, 0.1, 1.4, 9.9, 1, "1 cup (165 g)", 165],
  ["Watermelon", "Fruit", 30, 0.6, 7.6, 0.2, 0.4, 6.2, 1, "1 cup (152 g)", 152],
  ["Orange juice", "Drinks", 45, 0.7, 10.4, 0.2, 0.2, 8.4, 1, "1 cup (248 g)", 248],
  ["Coffee, black", "Drinks", 1, 0.1, 0, 0, 0, 0, 2, "1 cup (237 g)", 237],
  ["Latte, 2% milk", "Drinks", 54, 3.5, 5.3, 2, 0, 5, 49, "grande 16 oz (473 g)", 473],
  ["Cola", "Drinks", 42, 0, 10.6, 0, 0, 10.6, 4, "1 can (368 g)", 368],
  ["Beer, regular", "Drinks", 43, 0.5, 3.6, 0, 0, 0, 4, "12 oz (356 g)", 356],
  ["Wine, red", "Drinks", 85, 0.1, 2.6, 0, 0, 0.6, 4, "5 oz glass (147 g)", 147],
  ["Smoothie, fruit", "Drinks", 64, 0.6, 15.5, 0.2, 1.2, 12, 5, "16 oz (480 g)", 480],
  ["Pizza, cheese", "Meals", 266, 11.4, 33.3, 9.7, 2.3, 3.6, 598, "1 slice (107 g)", 107],
  ["Pizza, pepperoni", "Meals", 298, 12.6, 33, 12.5, 2.3, 3.6, 683, "1 slice (111 g)", 111],
  ["Hamburger on bun", "Meals", 254, 14, 25, 11, 1.5, 5, 450, "1 burger (226 g)", 226],
  ["Cheeseburger on bun", "Meals", 265, 15, 23, 12.6, 1.4, 5, 540, "1 burger (240 g)", 240],
  ["Burrito, bean and cheese", "Meals", 206, 8, 28, 7, 3.5, 1.8, 520, "1 burrito (250 g)", 250],
  ["Chicken caesar salad", "Meals", 127, 10, 5, 7.5, 1.5, 1.5, 300, "1 bowl (300 g)", 300],
  ["Sushi roll, california", "Meals", 129, 2.6, 18.4, 3.7, 0.6, 3, 428, "8 pieces (240 g)", 240],
  ["Spaghetti with meat sauce", "Meals", 150, 7.2, 19.7, 4.6, 1.7, 3.4, 260, "1 plate (350 g)", 350],
  ["Fried rice", "Meals", 174, 5.1, 25.2, 5.8, 0.9, 0.6, 396, "1 cup (198 g)", 198],
  ["Chicken tikka masala with rice", "Meals", 150, 8.5, 16, 5.8, 1, 2.5, 380, "1 plate (400 g)", 400],
  ["Turkey sandwich", "Meals", 210, 13, 25, 6, 2.5, 4, 690, "1 sandwich (180 g)", 180],
  ["Pad thai", "Meals", 175, 7, 23, 6.3, 1.2, 6, 520, "1 plate (350 g)", 350],
  ["Ramen, instant, prepared", "Meals", 64, 1.6, 9.2, 2.4, 0.4, 0.3, 470, "1 bowl (550 g)", 550],
  ["Dark chocolate 70%", "Snacks", 598, 7.8, 45.9, 42.6, 10.9, 24, 20, "1 oz (28 g)", 28],
  ["Potato chips", "Snacks", 536, 7, 53, 34.6, 4.4, 0.3, 525, "1 oz (28 g)", 28],
  ["Popcorn, air-popped", "Snacks", 387, 12.9, 77.8, 4.5, 14.5, 0.9, 8, "3 cups (24 g)", 24],
  ["Protein bar", "Snacks", 350, 33, 37, 11, 10, 5, 330, "1 bar (60 g)", 60],
  ["Ice cream, vanilla", "Snacks", 207, 3.5, 23.6, 11, 0.7, 21.2, 80, "1/2 cup (66 g)", 66],
  ["Cookie, chocolate chip", "Snacks", 488, 5.4, 64, 24, 2.4, 33, 386, "1 cookie (30 g)", 30],
  ["Croissant", "Snacks", 406, 8.2, 45.8, 21, 2.6, 11.3, 467, "1 medium (57 g)", 57],
  ["Muffin, blueberry", "Snacks", 377, 4.4, 54, 16, 1.4, 28, 336, "1 muffin (113 g)", 113],
  ["Rice cake", "Snacks", 387, 8.2, 81.5, 2.8, 4.2, 0.9, 29, "1 cake (9 g)", 9],
  ["Honey", "Snacks", 304, 0.3, 82.4, 0, 0.2, 82.1, 4, "1 tbsp (21 g)", 21],
];

export const FOODS: Food[] = ROWS.map((r, i) => ({
  id: `f${i + 1}`,
  name: r[0],
  category: r[1],
  per100: { kcal: r[2], protein: r[3], carbs: r[4], fat: r[5], fiber: r[6], sugar: r[7], sodium: r[8] },
  serving: { label: r[9], grams: r[10] },
}));

export function searchFoods(query: string, limit = 25): Food[] {
  const q = query.trim().toLowerCase();
  if (!q) return FOODS.slice(0, limit);
  const terms = q.split(/\s+/);
  return FOODS.map((f) => {
    const name = f.name.toLowerCase();
    if (!terms.every((t) => name.includes(t) || f.category.toLowerCase().includes(t))) return null;
    const score = (name.startsWith(q) ? 0 : 10) + (name.includes(q) ? 0 : 5) + name.length / 100;
    return { f, score };
  })
    .filter((x): x is { f: Food; score: number } => x !== null)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.f);
}

export function scaleFood(food: Food, grams: number) {
  const k = grams / 100;
  const p = food.per100;
  return {
    kcal: Math.round(p.kcal * k),
    protein: Math.round(p.protein * k * 10) / 10,
    carbs: Math.round(p.carbs * k * 10) / 10,
    fat: Math.round(p.fat * k * 10) / 10,
    fiber: Math.round(p.fiber * k * 10) / 10,
    sugar: Math.round(p.sugar * k * 10) / 10,
    sodium: Math.round(p.sodium * k),
  };
}
