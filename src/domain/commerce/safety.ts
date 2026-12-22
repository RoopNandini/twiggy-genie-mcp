import { AuthError } from "../auth";

export const diets = {
  jain: ["jain"],
  veg: ["jain", "veg"],
  eggetarian: ["jain", "veg", "eggetarian"],
  nonveg: ["jain", "veg", "eggetarian", "nonveg"],
};

const aliases = new Map(Object.entries({
  peanuts: "peanut", groundnut: "peanut", groundnuts: "peanut",
  tree_nuts: "tree_nut", treenut: "tree_nut", treenuts: "tree_nut",
  eggs: "egg", milk: "dairy", soya: "soy", soybean: "soy",
  nuts: "nuts", nut: "nuts",
}));
const known = new Set(["peanut", "tree_nut", "soy", "egg", "shellfish", "gluten", "dairy"]);

function tags(values: string[]) {
  return values.flatMap(value => {
    const key = value.normalize("NFKC").trim().toLowerCase().replace(/[ -]+/g, "_");
    const tag = aliases.get(key) ?? key;
    return tag === "nuts" ? ["tree_nut", "peanut"] : [tag];
  });
}

export type SafetyRow = {
  user_diet: keyof typeof diets;
  user_allergens: string[];
  diet: string;
  allergens: string[];
};

export function blocked(row: SafetyRow) {
  if (!diets[row.user_diet]?.includes(row.diet)) return "Diet conflict";
  const avoid = tags(row.user_allergens);
  const ingredients = tags(row.allergens);
  if ([...avoid, ...ingredients].some(tag => !known.has(tag))) return "Unrecognized allergen";
  if (ingredients.some(tag => avoid.includes(tag))) return "Allergen conflict";
  return null;
}

export function requireSafe(row: SafetyRow) {
  const reason = blocked(row);
  if (reason) throw new AuthError(409, reason);
}
