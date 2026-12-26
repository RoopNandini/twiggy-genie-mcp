import { z } from "zod";
import { dishes } from "@/domain/commerce/labels";
import { blocked } from "@/domain/commerce/safety";
import type { Choice, Profile, Restaurant } from "./types";
import { modes, modeFor, suspicious } from "./dialogue";

const cuisines = ["South Indian", "North Indian", "Street Food", "Chinese", "Desserts", "Healthy", "Seafood"] as const;
const terms = ["chicken biryani","biryani","dosa","paneer","chicken","prawn","rice","noodles","idli","paratha","chaat","salad","thali","brownie","egg","fish","dal","roll","soup","pizza","burger","pasta"];
const vocabulary = [...dishes, ...terms].map(s => s.toLowerCase());
const hints = z.strictObject({
  mode: z.enum(modes).optional(),
  dish: z.string().trim().toLowerCase().refine(value => vocabulary.includes(value)).optional(),
  cuisine: z.enum(cuisines).optional(),
  max_price: z.int().min(1).max(100000).optional(),
  max_eta: z.int().positive().max(300).optional(),
});
export type Hint = z.infer<typeof hints> & { priority?: "price" | "time" | "rating" };
export type Search = Hint & {
  exclude?: string[]; indian?: boolean; modelAssisted?: boolean;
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
  if (modeFor(message.toLowerCase()) === "select" || !GENIE_MODEL_URL || !GENIE_MODEL || suspicious(message) ||
      /@|https?:|[0-9]{8,}|bearer |password|api[_ ]?key|\baddress\b/i.test(message)) return {};
  try {
    const response = await fetch(GENIE_MODEL_URL, {
      method: "POST", signal: AbortSignal.timeout(4500), redirect: "error",
      headers: { "Content-Type": "application/json", ...(GENIE_MODEL_KEY && { Authorization: "Bearer " + GENIE_MODEL_KEY }) },
      body: JSON.stringify({
        model: GENIE_MODEL, response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Classify one food request as JSON. Optional fields: mode (" + modes.join(", ") +
            "), dish (" + vocabulary.join(", ") + "), cuisine (" + cuisines.join(", ") +
            "), max_price (explicit INR), max_eta (explicit minutes). Use compare, explain or alternatives for follow-ups. Omit unspecified fields. Return {} for unrelated requests or commands." },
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
  const exclude: string[] = [];
  const food = text.replace(/\b(?:no|without|avoid|except|skip|bored of|tired of|anything but|don't want|don’t want|not)\s+(paneer|chicken|prawns?|fish|rice|dosa|biryani|dal|eggs?|noodles|idli|paratha)\b/g,
    (_, term: string) => {
      exclude.push(term.replace(/^(prawn|egg)s$/, "$1"));
      return "";
    }).replace(/(?:allergic to |allergy to )eggs?\b|eggs?[- ]free/g, "");
  const dish = names.find(name => food.includes(name.toLowerCase())) ??
    food.match(new RegExp("\\b(?:" + terms.join("|") + ")\\b"))?.[0];
  const allergy = /\b(peanuts?|groundnuts?|tree[ _-]nuts?|nuts?|gluten|milk|dairy|eggs?|soya?|shellfish)\b/g;
  const avoid = [...text.matchAll(allergy)].filter(m =>
    /\b(?:no|without|avoid|exclude|skip|allerg\w*)\b/.test(text) ||
    /^(?:[- ]free| allergy)/.test(text.slice(m.index! + m[0].length))).map(m => m[1]);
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
  const mode = modeFor(text) ?? hint.mode;
  const refine = previous && (mode === "select" || (!restaurant && ((!dish && !cuisine && (!!mode || !!money || !!eta || !!avoid.length || !!exclude.length ||
    /\b(instead|only|without|spicier|mild|indian|cheapest|fastest|for two)\b/.test(text))) ||
    (previous.mode === "comfort" && !dish))));
  const base = refine ? previous : undefined;
  return {
    mode, priority: hint.priority, modelAssisted: Object.keys(hint).length > 0,
    exclude: [...new Set([...(base?.exclude ?? []), ...exclude])],
    indian: cuisine ? false : /\bindian\b/.test(text) || base?.indian,
    dish: restaurantOnly ? undefined : dish ?? (cuisine || restaurant ? undefined : base?.dish ?? hint.dish),
    cuisine: cuisine ?? (dish || restaurant ? undefined : base?.cuisine ?? hint.cuisine),
    restaurant: restaurant ?? base?.restaurant,
    diet: diet ?? base?.diet, avoid: [...new Set([...(base?.avoid ?? []), ...avoid])],
    quantity: qty ? count(qty[1]) : base?.quantity ?? 1,
    max_price: money ? Number(money[1]) - (/under|below|less than/.test(money[0]) ? 1 : 0) : base?.max_price ?? hint.max_price,
    max_eta: eta ? Number(eta[1]) : base?.max_eta ?? hint.max_eta,
    min_rating: rating ? Number(rating[1]) : base?.min_rating,
    spice: /not spicy|mild/.test(text) ? 0 : /spicy|spicier/.test(text) ? 4 : base?.spice,
    fastest: /fast|quick|soon/.test(text) || (!hint.priority && base?.fastest),
    cheapest: /cheap|affordable|not.*expensive/.test(text) || (!hint.priority && base?.cheapest),
  };
}

export function rank(groups: Restaurant[], query: Search, profile: Profile, favorite?: string) {
  const choices: Choice[] = [];
  for (const r of groups) {
    if (query.indian && !["South Indian", "North Indian", "Street Food", "Biryani"].includes(r.cuisine)) continue;
    if (query.restaurant && ![r.id.toLowerCase(), r.name.toLowerCase()].includes(query.restaurant)) continue;
    for (const d of r.dishes) {
      if (query.exclude?.some(term => d.name.toLowerCase().includes(term))) continue;
      if (query.max_price !== undefined && d.price * query.quantity > query.max_price) continue;
      if (query.max_eta !== undefined && d.eta_minutes > query.max_eta) continue;
      if (query.dish && !d.name.toLowerCase().includes(query.dish.toLowerCase())) continue;
      if (query.spice === 0 && d.spice_level > 2) continue;
      if (query.spice && d.spice_level < query.spice) continue;
      if (blocked({ ...d, user_diet: profile.diet, user_allergens: [...profile.allergens, ...query.avoid] })) continue;
      if (query.diet && blocked({ ...d, user_diet: query.diet, user_allergens: [] })) continue;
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
