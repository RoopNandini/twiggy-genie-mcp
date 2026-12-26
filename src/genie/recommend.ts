import type { Choice } from "./types";
import type { Search } from "./search";

// Call only after filtering against the current catalog, profile and budget.
export function recommend(options: Choice[], query: Search, message: string) {
  const priority = query.priority ??
    (/\b(best value|value for money|bang for)\b/.test(message) ? "value" :
    /\b(fastest|quickest|soonest)\b/.test(message) ? "time" :
    /\b(cheapest|lowest price|most affordable)\b/.test(message) ? "price" :
    /\b(highest[ -]rated|best rated)\b/.test(message) ? "rating" :
    query.fastest ? "time" : query.cheapest ? "price" : "rating");
  const score = (dish: Choice) => priority === "time" ? -dish.eta_minutes :
    priority === "price" ? -dish.price : priority === "value" ? dish.rating / dish.price : dish.rating;
  const [best, second] = [...options].sort((a,b) =>
    score(b)-score(a) || b.rating-a.rating || a.price-b.price || a.eta_minutes-b.eta_minutes);
  const reason = {time:"shortest wait", price:"lowest price", value:"highest rating per rupee", rating:"highest rating"}[priority];
  const facts = best.rating + "/5 · ₹" + best.price * query.quantity +
    (query.quantity > 1 ? " for " + query.quantity : "") + " · about " + best.eta_minutes + " min.";
  let why = "It’s the only option that fits.";
  if (second) {
    const saving = (second.price-best.price)*query.quantity;
    const minutes = second.eta_minutes-best.eta_minutes;
    why = (score(best) === score(second) ? "It’s tied for the " : "It has the ") + reason + ".";
    if (saving > 0) why += " You save ₹" + saving + " compared with " + second.name + ".";
    else if (minutes > 0) why += " It arrives about " + minutes + " min before " + second.name + ".";
    else if (saving < 0) why += " It costs ₹" + -saving + " more than " + second.name + ".";
  }
  return {best, text: "I’d pick " + best.name + " from " + best.restaurant + ". " + why +
    " " + facts + " Say “add it” to put it in your cart."};
}
