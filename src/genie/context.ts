import type { Restaurant } from "./types";

export const conditions = ["Time only","Rainy","Hot","Cool"] as const;
export type Weather = typeof conditions[number];

export function suggest(catalog:Restaurant[], budget:number, weather:Weather, at:Date) {
  const hour = Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",hourCycle:"h23"}).format(at));
  const [period,meal] = hour>=5 && hour<11 ? ["Breakfast",/idli|dosa|upma|paratha|vada/i] as const :
    hour>=11 && hour<16 ? ["Lunch",/rice|biryani|thali|bowl|salad/i] as const :
    hour>=16 && hour<19 ? ["Evening snack",/chaat|puri|pav|dabeli|roll/i] as const :
    hour>=19 && hour<23 ? ["Dinner",/dal|paneer|curry|thali|biryani/i] as const :
    ["Late bite",/idli|khichdi|salad|upma|custard/i] as const;
  const pattern = {"Time only":null,Rainy:/vada|pav|paratha|khichdi|sambar/i,
    Hot:/salad|custard|rasmalai|lemon rice/i,Cool:/curry|dal|khichdi|biryani|paratha/i}[weather];
  const options = catalog.flatMap(r=>r.dishes.filter(d=>d.price<=budget && d.name!=="Dish"));
  const score = (d:typeof options[number]) => (pattern?.test(d.name)?10:0)+(meal.test(d.name)?5:0)+d.rating;
  const dish = options.sort((a,b)=>score(b)-score(a)||a.eta_minutes-b.eta_minutes)[0];
  if (!dish) return;
  const reason = pattern?.test(dish.name) ? weather+" day" : meal.test(dish.name) ? period : "Within budget";
  return {reason,dish};
}
