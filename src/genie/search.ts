import { z } from "zod";
import { dishes } from "@/domain/commerce/labels";
import { blocked } from "@/domain/commerce/safety";
import type { Choice, Profile, Restaurant } from "./types";

const cuisines = ["South Indian", "North Indian", "Street Food", "Chinese", "Desserts", "Healthy", "Seafood"] as const;
const hints = z.strictObject({
  dish: z.string().trim().min(2).max(60).optional(),
  cuisine: z.enum(cuisines).optional(),
  max_price: z.int().min(1).max(100000).optional(),
  max_eta: z.int().positive().max(300).optional(),
});
type Hint = z.infer<typeof hints>;
export type Search = Hint & {
  diet?: Profile["diet"]; spice?: number; avoid: string[]; restaurant?: string;
  quantity: number; fastest?: boolean; cheapest?: boolean; min_rating?: number;
};

const names = [...dishes].sort((a,b) => b.length - a.length);
export const numberWord = "(?:[0-9]{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)";
export function count(value: string) {
  return /^\d+$/.test(value) ? Number(value) :
    ["zero","one","two","three","four","five","six","seven","eight","nine","ten"].indexOf(value);
}

// The optional model has no tool credentials or authority to mutate the cart.
export async function interpret(message: string): Promise<Hint> {
  const { GENIE_MODEL_URL, GENIE_MODEL, GENIE_MODEL_KEY } = process.env;
  if (!GENIE_MODEL_URL || !GENIE_MODEL) return {};
  try {
    const response = await fetch(GENIE_MODEL_URL, {
      method: "POST", signal: AbortSignal.timeout(4500), redirect: "error",
      headers: { "Content-Type": "application/json", ...(GENIE_MODEL_KEY && { Authorization: "Bearer " + GENIE_MODEL_KEY }) },
      body: JSON.stringify({
        model: GENIE_MODEL, response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Return only a JSON object with explicit food search criteria. Optional fields: dish (short dish name), cuisine (" + cuisines.join(", ") + "), max_price (INR), max_eta (minutes). Omit unspecified fields. For ambiguous or unrelated requests return {}." },
          { role: "user", content: message },
        ],
      }),
    });
    if (response.ok) return hints.parse(JSON.parse((await response.json()).choices[0].message.content));
  } catch { /* The local parser remains available without the configured model. */ }
  return {};
}

export function parseSearch(message: string, hint: Hint = {}, previous?: Search): Search {
  const text = message.toLowerCase().replace(/(\d),(?=\d{3})/g,"$1").replace(/biryanis\b/g,"biryani").replace(/dosas\b/g,"dosa");
  const cuisine = cuisines.find(c => text.includes(c.toLowerCase())) ??
    (/\b(dessert|sweet|sweets)\b/.test(text) ? "Desserts" : /\blight\b/.test(text) ? "Healthy" : undefined);
  const food = text.replace(/(?:no |without |avoid |allergic to )eggs?\b|eggs?[- ]free/g, "");
  const dish = names.find(name => food.includes(name.toLowerCase())) ??
    food.match(/\b(?:chicken biryani|biryani|dosa|paneer|chicken|prawn|rice|noodles|idli|paratha|chaat|salad|thali|brownie|egg|fish|dal|roll|soup|pizza|burger|pasta)\b/)?.[0];
  const allergy = /(?:no |without |avoid |allergic to |allergy to )?(peanuts?|tree nuts?|gluten|milk|dairy|eggs?|soy|shellfish)(?:[- ]free| allergy)?/g;
  const avoid = [...text.matchAll(allergy)].filter(m => m[0] !== m[1] || /allerg|without|avoid/.test(text)).map(m => m[1]);
  const diet = /\bjain\b/.test(text) ? "jain" : /\beggetarian\b/.test(text) ? "eggetarian" :
    /\bnon[ -]?veg/.test(text) ? "nonveg" : /\bveg(etarian)?\b/.test(text) ? "veg" : undefined;
  const eta = text.match(/(\d+)\s*(?:minutes?|mins?)\b/);
  const money = text.match(/\b(?:under|below|up to|less than|budget(?: of)?|within|max(?:imum)?(?: (?:spend|budget|price)(?: of)?)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)\b(?!\s*min)/)
    ?? text.match(/₹\s*(\d+)/);
  const rating = text.match(/(?:rating|rated)\s*(?:above|over|at least)?\s*([0-5](?:\.\d)?)/);
  const qty = text.match(new RegExp("^(?:please )?(?:(?:order|add|get|bring)(?: me)? )?("+numberWord+") (?!mins?\\b|minutes?\\b)(?=[a-z])")) ??
    text.match(new RegExp("for ("+numberWord+")\\b"));
  const restaurant = text.match(/\b(?:r\d{3}|\w+ (?:hub|house|cafe|co|point|junction|express|darbar|kitchen|corner) \d+)\b/i)?.[0];
  const restaurantOnly = restaurant && dish && restaurant.includes(dish.toLowerCase()) &&
    !text.replace(restaurant, "").includes(dish.toLowerCase());
  const refine = previous && !dish && !cuisine && !restaurant && /cheaper|faster|instead|under|below|within|only|without|spicier/.test(text);
  const base = refine ? previous : undefined;
  return {
    dish: restaurantOnly ? undefined : dish ?? (cuisine || restaurant ? undefined : hint.dish ?? base?.dish),
    cuisine: cuisine ?? (dish || restaurant ? undefined : hint.cuisine ?? base?.cuisine),
    restaurant: restaurant ?? base?.restaurant,
    diet: diet ?? base?.diet, avoid: [...new Set([...(base?.avoid ?? []), ...avoid])],
    quantity: qty ? count(qty[1]) : base?.quantity ?? 1,
    max_price: money ? Number(money[1]) - (/under|below|less than/.test(money[0]) ? 1 : 0) : hint.max_price ?? base?.max_price,
    max_eta: eta ? Number(eta[1]) : hint.max_eta ?? base?.max_eta,
    min_rating: rating ? Number(rating[1]) : base?.min_rating,
    spice: /not spicy|mild/.test(text) ? 0 : /spicy|spicier/.test(text) ? 4 : base?.spice,
    fastest: /fast|quick|soon/.test(text), cheapest: /cheap|affordable|budget/.test(text),
  };
}

export function rank(groups: Restaurant[], query: Search, profile: Profile, favorite?: string) {
  const choices: Choice[] = [];
  for (const r of groups) {
    if (query.restaurant && ![r.id.toLowerCase(), r.name.toLowerCase()].includes(query.restaurant)) continue;
    for (const d of r.dishes) {
      if (query.max_price !== undefined && d.price * query.quantity > query.max_price) continue;
      if (query.max_eta !== undefined && d.eta_minutes > query.max_eta) continue;
      if (query.dish && !d.name.toLowerCase().includes(query.dish.toLowerCase())) continue;
      if (query.spice === 0 && d.spice_level > 2) continue;
      if (query.spice && d.spice_level < query.spice) continue;
      if (blocked({ ...d, user_diet: profile.diet, user_allergens: query.avoid })) continue;
      choices.push({ ...d, restaurant: r.name, restaurant_id: r.id });
    }
  }
  function score(d: Choice) {
    if (query.fastest) return -d.eta_minutes;
    if (query.cheapest) return -d.price;
    return d.rating + (d.name === favorite ? 1 : 0) + (d.price * query.quantity <= profile.default_budget ? 2 : 0)
      + (d.name.toLowerCase() === query.dish?.toLowerCase() ? 2 : 0);
  }
  const seen = new Set<string>();
  return choices.sort((a,b) => score(b)-score(a) || a.price-b.price).filter(d => {
    if (seen.has(d.name)) return false;
    seen.add(d.name);
    return true;
  }).slice(0, 4);
}
