import { authenticated } from "@/domain/auth";
import { catalog } from "@/domain/commerce/catalog";
import { blocked } from "@/domain/commerce/safety";
import { respond } from "../../respond";

export function GET(request: Request) {
  return respond(() => authenticated(request, async (db, owner) => {
    const { rows } = await db.query("SELECT context->'avoid' AS avoid FROM genie_state WHERE user_id=$1", [owner]);
    const groups = await catalog(db, owner, {});
    const avoid: string[] = rows[0]?.avoid ?? [];
    if (!avoid.length) return groups;
    // The catalog already enforces the saved profile. Apply extra chat exclusions here.
    return groups.map(r => ({
      ...r, dishes: r.dishes.filter(d => !blocked({ ...d, user_diet: "nonveg", user_allergens: avoid })),
    })).filter(r => r.dishes.length);
  }));
}
