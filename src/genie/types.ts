import type { catalog } from "@/domain/commerce/catalog";
import type { viewCart } from "@/domain/commerce/cart";

export type Profile = {
  city: string; diet: "veg" | "jain" | "eggetarian" | "nonveg";
  default_budget: number; allergens: string[]; address: string;
};
export type Cart = Awaited<ReturnType<typeof viewCart>>;
export type Restaurant = Awaited<ReturnType<typeof catalog>>[number];
export type Choice = Restaurant["dishes"][number] & { restaurant: string; restaurant_id: string };
export type Order = { id: string; total: number; status: string; can_cancel?: boolean };
export type Reply = {
  text: string; choices?: Choice[]; approval?: string; order?: Order;
  cart?: Cart; favorite?: string; review?: boolean;
};
export type Trace = { tool: string; input: string; result: string };
export type Event =
  | { type: "tool"; trace: Trace }
  | { type: "text"; delta: string }
  | { type: "done"; reply: Reply }
  | { type: "error"; message: string };
