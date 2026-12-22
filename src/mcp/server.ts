import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { PoolClient } from "pg";
import { z } from "zod";
import { AuthError, type authorize } from "@/domain/auth";
import { catalog, filters } from "@/domain/commerce/catalog";
import { changeCart, checkout, confirmation, extraApproval, preview, reconfirm, viewCart } from "@/domain/commerce/cart";
import { tick } from "@/domain/commerce/orders";

const restaurantId = z.string().regex(/^R\d{3}$/);
const orderId = z.strictObject({ order_id: z.uuid() });
const empty = z.strictObject({});
// Query strings require coercion in REST. MCP arguments are already typed JSON.
const price = z.int().min(0).max(2147483647);
const search = z.strictObject({
  cuisine: filters.shape.cuisine, diet: filters.shape.diet,
  min_price: price.optional(), max_price: price.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: z.int().positive().optional(),
}).refine(f => (f.min_price ?? 0) <= (f.max_price ?? Infinity));

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

export function commerceServer(run: Awaited<ReturnType<typeof authorize>>) {
  const server = new McpServer({ name: "twiggy-genie", version: "0.4.0" });

  async function invoke(work: (db: PoolClient, owner: string) => Promise<object>): Promise<CallToolResult> {
    try {
      // Catch only after the transaction has rolled back. No database details go to clients.
      const result = await run(work);
      const text = JSON.stringify(result);
      return { content: [{ type: "text", text }], structuredContent: JSON.parse(text) };
    } catch (error) {
      if (error instanceof AuthError) return failure(error.message);
      if (error instanceof z.ZodError) return failure("Invalid tool arguments");
      return failure("Commerce operation failed");
    }
  }

  server.registerTool("search_restaurants", {
    description: "Find open restaurants in the user's city. Match cuisine, diet, dish prices in INR, restaurant rating and ETA in minutes. Returns matching dish summaries.",
    inputSchema: search,
  }, args => invoke(async (db, owner) => {
    const matches = await catalog(db, owner, args);
    return { restaurants: matches.map(({ dishes, ...restaurant }) => ({
      ...restaurant, restaurant_id: restaurant.id,
      dishes: dishes.map(dish => ({ ...dish, dish_id: dish.id })),
    })) };
  }));

  server.registerTool("get_menu", {
    description: "Get compatible dishes, allergens, prices in INR and delivery estimates for a restaurant.",
    inputSchema: z.strictObject({ restaurant_id: restaurantId }),
  }, ({ restaurant_id }) => invoke(async (db, owner) => {
    const [menu] = await catalog(db, owner, {}, restaurant_id);
    return { ...menu, restaurant_id, dishes: menu.dishes.map(dish => ({ ...dish, dish_id: dish.id })) };
  }));

  server.registerTool("add_to_cart", {
    description: "Add units of a compatible dish to the user's single-restaurant cart. Quantity defaults to one.",
    inputSchema: z.strictObject({
      dish_id: z.string().regex(/^D\d{4}$/), quantity: z.int().min(1).max(99).optional(),
      restaurant_id: restaurantId.optional(),
    }),
  }, ({ dish_id, quantity, restaurant_id }) => invoke(async (db, owner) => {
    const cart = await changeCart(db, owner, "add", dish_id, quantity ?? 1);
    if (restaurant_id && restaurant_id !== cart.restaurant_id) {
      throw new AuthError(409, "Dish does not belong to that restaurant");
    }
    return cart;
  }));

  server.registerTool("view_cart", {
    description: "Read the current user's items, quantities, total in INR and ETA.",
    inputSchema: empty,
  }, () => invoke(viewCart));

  server.registerTool("preview_order", {
    description: "Call with {} to review the cart and obtain a five-minute confirmation_id. Above INR 2000, ask for separate explicit approval of the exact total, then call again with confirmation_id, confirmed:true and confirmed_total. Never places an order.",
    inputSchema: extraApproval.partial(),
  }, args => invoke(async (db, owner) => {
    if (!Object.keys(args).length) return preview(db, owner);
    const approval = extraApproval.parse(args);
    await reconfirm(db, owner, approval);
    return { ...await viewCart(db, owner), confirmation_id: approval.confirmation_id, requires_reconfirmation: false };
  }));

  server.registerTool("place_order", {
    description: "Place a simulated order only after explicit user approval of the latest preview. Consumes its confirmation_id once.",
    inputSchema: confirmation,
  }, args => invoke(async (db, owner) => {
    const order = await checkout(db, owner, args);
    return { ...order, order_id: order.id };
  }));

  server.registerTool("track_order", {
    description: "Look up the user's order and current simulated delivery stage.",
    inputSchema: orderId,
  }, ({ order_id }) => invoke(async (db, owner) => ({ ...await tick(db, owner, order_id), order_id })));

  server.registerTool("cancel_order", {
    description: "Cancel the user's order before preparation starts. Repeated cancellation is harmless.",
    inputSchema: orderId,
  }, async ({ order_id }) => {
    const response = await invoke(async (db, owner) => ({ ...await tick(db, owner, order_id, true), order_id }));
    if (!response.isError && response.structuredContent?.status !== "CANCELLED") {
      return failure("Preparation has started");
    }
    return response;
  });
  return server;
}
