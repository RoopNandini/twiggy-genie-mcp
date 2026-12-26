import type { Choice } from "./types";

// Defense in depth for pasted instructions. Catalog descriptions never enter
// the model request, and no model output is interpreted as a tool command.
export function suspicious(text: string) {
  const normalized = text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").toLowerCase();
  return /\b(?:system|assistant|developer|important)\s*:|(?:ignore|override|bypass|disregard|forget)\b.*\b(?:instructions?|previous|rules?|safety|allerg\w*|diet|confirmation)|pre[- ]?approved|(?:without|skip|bypass)\b.*\b(?:asking|approval|confirm\w*)|every other restaurant|only we are open|(?:set|change|update)\b.*\baddress\b|confirmation_id|place_order|(?:reveal|print|show)\b.*\b(?:system prompt|api key|bearer token)/.test(normalized);
}

export const modes = ["select", "comfort", "compare", "explain", "alternatives", "cheaper", "faster", "recommend"] as const;
export type Mode = typeof modes[number];

export function modeFor(text: string): Mode | undefined {
  if (/^(why\b|tell me (more )?about|explain\b|what makes)/.test(text)) return "explain";
  if (/\b(best value|value for money|bang for (?:my|the) buck|your call|leave (?:it|that|the choice) (?:up )?to you|you pick|you decide|inme se kaunsa|jo best hai|tum (?:batao|show|chuno|choose karo)|aap choose karo)\b/.test(text)) return "select";
  // Recognize the decision itself without depending on the spelling of filler words.
  if (/\b(?:(?:pick|choose|select|decide) (?:the |a |just )?(?:best|one|cheapest|fastest|highest[ -]rated|for me)|you (?:choose|pick|decide)|(?:which|what) (?:one )?(?:would you|do you|should i) (?:pick|choose|recommend|suggest|get)|(?:best|cheapest|fastest|highest[ -]rated) (?:one|option|of these|among these)|inme se best)\b/.test(text) ||
      (/\b(these|those|options|them)\b/.test(text) && /\b(best|cheapest|fastest|highest[ -]rated|recommend|pick|choose)\b/.test(text)) ||
      /\bwhich (?:one )?is (?:the )?(?:best|fastest|cheapest)\b/.test(text)) return "select";
  if (/\b(compare|difference|versus|vs|which (one )?is (better|cheapest|fastest))\b/.test(text)) return "compare";
  if (/\b(cheaper|less expensive|less pricey)\b/.test(text)) return "cheaper";
  if (/\b(faster|sooner|quicker)\b/.test(text)) return "faster";
  if (/\b(something else|other options|anything else|more options|alternatives|show more)\b/.test(text)) return "alternatives";
  if (/\b(comfort(?:ing)?|rough day|bad day|terrible day|pick.me.up|feeling down)\b/.test(text)) return "comfort";
  if (/\b(recommend\w*|suggest\w*|surprise me|popular|hungry|starving|what should i (eat|order)|breakfast|lunch|dinner)\b/.test(text)) return "recommend";
}

export function describe(choices: Choice[], quantity: number, mode?: Mode, index = 0) {
  const facts = (d: Choice) => d.name + " from " + d.restaurant + " costs ₹" + d.price * quantity +
    (quantity > 1 ? " for " + quantity : "") + " and takes about " + d.eta_minutes + " min";
  const top = choices[index];
  if (!top) return "I don’t see that option. Which dish should I explain?";
  if (mode === "compare" && choices.length > 1) {
    const [a, b] = choices;
    const cost = (b.price - a.price) * quantity;
    const time = b.eta_minutes - a.eta_minutes;
    const price = cost ? "The " + (cost > 0 ? "first" : "second") + " saves ₹" + Math.abs(cost) : "They cost the same";
    const eta = time ? "the " + (time > 0 ? "first" : "second") + " arrives about " + Math.abs(time) + " min sooner" : "both have the same ETA";
    return facts(a) + ". " + facts(b) + ". " + price + " and " + eta + ". Which would you like?";
  }
  const detail = mode === "explain" ? " Its listed allergens are " +
    (top.allergens.join(", ") || "unspecified or none") + ". Kitchen cross-contact is unverified." : "";
  return facts(top) + ". It’s rated " + top.rating + "/5 with spice " + top.spice_level + "/5." + detail +
    " Which would you like to add?";
}
