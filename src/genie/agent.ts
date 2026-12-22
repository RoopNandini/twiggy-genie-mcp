import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { PoolClient } from "pg";
import { z } from "zod";
import { AuthError } from "@/domain/auth";
import { changeCart, viewCart } from "@/domain/commerce/cart";
import { labels } from "@/domain/commerce/labels";
import { commerceServer } from "@/mcp/server";
import { count, numberWord, parseSearch, rank, type Search } from "./search";
import type { Cart, Choice, Order, Profile, Reply, Restaurant, Trace } from "./types";

export const input = z.strictObject({
  message: z.string().trim().min(1).max(600),
  reply_to: z.uuid().optional(),
});
type Input = z.infer<typeof input>;
interface Context {
  choices?: Choice[];
  query?: Search;
  pending?: { nonce: string; id: string; total: number; high: boolean; second?: boolean };
  focus?: string;
}
interface Preview extends Cart { confirmation_id: string; requires_reconfirmation: boolean }

export async function account(db: PoolClient, owner: string) {
  const { rows: [profile] } = await db.query<Profile>(
    "SELECT city,diet,address,allergens,default_budget FROM profiles WHERE user_id=$1", [owner]);
  const { rows: [favorite] } = await db.query<{ name: string }>(`
    SELECT item->>'name' AS name FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) item
    WHERE o.user_id=$1 AND o.status <> 'CANCELLED' AND item ? 'name'
    GROUP BY item->>'name' ORDER BY count(*) DESC, max(o.placed_at) DESC, name LIMIT 1`, [owner]);
  const { rows: [latest] } = await db.query<{ id: string }>(
    "SELECT id FROM orders WHERE user_id=$1 ORDER BY placed_at DESC LIMIT 1", [owner]);
  return { profile, favorite: favorite && labels.dish(favorite.name), latest: latest?.id };
}

export async function turn(db: PoolClient, owner: string, request: Input, query: Search,
  trace: (event: Trace) => void): Promise<Reply> {
  await db.query("INSERT INTO genie_state(user_id) VALUES($1) ON CONFLICT DO NOTHING", [owner]);
  const { rows: [row] } = await db.query<{context: Context}>(
    "SELECT context FROM genie_state WHERE user_id=$1 FOR UPDATE", [owner]);
  const state = row.context;
  const { profile, favorite, latest } = await account(db, owner);
  const message = request.message.toLowerCase().trim();
  const pending = state.pending;
  delete state.pending;

  // Each turn owns one transaction. Any failed tool aborts the entire turn.
  const server = commerceServer(work => work(db, owner));
  const client = new Client({ name: "genie", version: "0.5.0" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  async function tool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const safeArgs = { ...args };
    delete safeArgs.confirmation_id;
    const input = JSON.stringify(safeArgs);
    trace({ tool: name, input, result: "Running" });
    const result = await client.callTool({ name, arguments: args }) as CallToolResult;
    if (result.isError || !result.structuredContent) {
      trace({ tool: name, input, result: "Blocked" });
      const first = result.content[0];
      throw new AuthError(409, first?.type === "text" ? first.text : "That action is unavailable.");
    }
    const out = result.structuredContent;
    const summary = Array.isArray(out.restaurants) ? out.restaurants.length + " restaurants" :
      Array.isArray(out.dishes) ? out.dishes.length + " dishes" :
      out.status ? String(out.status) : "₹" + out.total;
    trace({ tool: name, input, result: summary });
    return out as T;
  }

  async function review(prefix = ""): Promise<Reply> {
    const cart = await tool<Preview>("preview_order");
    const nonce = randomUUID();
    state.pending = { nonce, id: cart.confirmation_id, high: cart.requires_reconfirmation, total: cart.total };
    const lines = cart.items.map(i => i.quantity + " × " + i.name).join(", ");
    return { text: prefix + lines + " from " + cart.restaurant + " · ₹" + cart.total +
      " · " + cart.eta_minutes + " min. Place this simulated order? Reply yes to approve.",
      review: true, approval: nonce };
  }

  async function edit(mode: "set" | "clear", dish?: string, qty?: number) {
    const cart = await changeCart(db, owner, mode, dish, qty);
    trace({ tool: "cart." + mode, input: JSON.stringify({ dish_id: dish, quantity: qty }), result: "₹" + cart.total });
    return cart;
  }

  async function add(dishId: string, quantity: number, replace = false): Promise<Reply> {
    if (quantity < 1 || quantity > 99) return { text: "How many would you like, from 1 to 99?" };
    if (replace) await edit("clear");
    await tool("add_to_cart", { dish_id: dishId, quantity });
    state.focus = dishId;
    delete state.choices;
    return review("Added. ");
  }

  async function respond(): Promise<Reply> {
    if (message === "yes") {
      if (!pending || request.reply_to !== pending.nonce) {
        return { text: "I need a current preview first. Review your cart before confirming." };
      }
      if (pending.high && !pending.second) {
        state.pending = { ...pending, second: true, nonce: randomUUID() };
        return { text: "This order exceeds ₹2,000. Please confirm ₹" + pending.total +
          " a second time by replying yes.", approval: state.pending.nonce, review: true };
      }
      const approval = { confirmation_id: pending.id };
      if (pending.high) await tool("preview_order", { ...approval, confirmed: true, confirmed_total: pending.total });
      const order = await tool<Order>("place_order", approval);
      return { text: "Order placed for ₹" + order.total + ". You can follow its progress in the order tracker.", order };
    }
    if (/^(no|no thanks|stop|never mind|nevermind|cancel checkout)[.!]?$/.test(message)) {
      return { text: "Checkout paused. Your cart is unchanged." };
    }
    if (/^(track|where is|status|cancel)\b/.test(message)) {
      if (!latest) return { text: "You don’t have an order yet." };
      const cancel = /^cancel (my |the |last )?order[.!]?$/.test(message);
      if (message.startsWith("cancel") && !cancel) return { text: "Do you mean cancel your latest order or clear your cart?" };
      const order = await tool<Order>(cancel ? "cancel_order" : "track_order", { order_id: latest });
      return { text: "Your latest order is " + order.status.toLowerCase().replaceAll("_"," ") + ".", order };
    }
    if (/^(clear|empty)( my| the)? cart$/.test(message)) {
      await edit("clear");
      delete state.focus;
      delete state.choices;
      delete state.query;
      return { text: "Your cart is empty." };
    }
    if (/^(show |view |check )?(my )?cart$/.test(message)) {
      const cart = await tool<Cart>("view_cart");
      return { text: cart.items.length ? "Your cart totals ₹" + cart.total + ". Review it when you’re ready." : "Your cart is empty." };
    }
    if (/^(checkout|check out|review( my)?( cart| order)?|preview( order)?|place( my| the)? order|confirm|yes[.!])$/.test(message)) {
      return review();
    }
    const set = message.match(new RegExp("^(?:make (?:it|that)|change (?:it )?to|set(?: d[0-9]{4})? to) ("+numberWord+")[.!]?$"));
    const ref = message.match(/\bd\d{4}\b/)?.[0].toUpperCase();
    if (ref && /^(add|order|replace|remove|set)\b/.test(message) &&
        (/\b(or|and|maybe|instead)\b|\?/.test(message) || message.match(/\bd\d{4}\b/g)!.length > 1)) {
      return { text: "Which single dish should I change? Please give one dish ID." };
    }
    if (set || /^remove\b/.test(message)) {
      const cart = await tool<Cart>("view_cart");
      const targets = cart.items.filter(i => ref ? i.dish_id === ref : message.includes(i.name.toLowerCase()));
      const item = targets.length === 1 ? targets[0] :
        !ref && (set || /^remove (it|that)$/.test(message)) ? cart.items.find(i => i.dish_id === state.focus) ??
          (cart.items.length === 1 ? cart.items[0] : undefined) : undefined;
      if (!item) return { text: cart.items.length ? "Which item should I change? Use its cart controls." : "Which dish would you like to add?" };
      const qty = set ? count(set[1]) : 0;
      if (qty > 99) return { text: "How many would you like, up to 99?" };
      const updated = await edit("set", item.dish_id, qty);
      state.focus = qty ? item.dish_id : undefined;
      return updated.items.length ? review("Updated. ") : { text: "Your cart is empty." };
    }
    const pick = message.match(/^(?:add |order |pick |choose )?(?:the )?(first|second|third|fourth|[1-4])(?: one)?[.!]?$/);
    if (pick || /^(add|order) (it|that)$/.test(message)) {
      const key = pick?.[1] ?? "1";
      const index = Number(key) || ["","first","second","third","fourth"].indexOf(key);
      const choice = state.choices?.[index-1];
      if (!choice || (!pick && (state.choices?.length ?? 0) > 1)) return { text: "Which dish would you like?" };
      return add(choice.id, state.query?.quantity ?? 1);
    }
    if (ref && /^(add|order|replace)\b/.test(message)) {
      const choice = state.choices?.find(c => c.id === ref);
      return add(ref, choice ? state.query?.quantity ?? 1 : query.quantity, message.startsWith("replace cart with "));
    }
    if (/\bvegan\b/.test(message)) {
      return { text: "This catalog has no vegan certification. Would you like to search for a different diet?" };
    }
    if (/\bmenu\b/.test(message) && query.restaurant?.match(/^r[0-9]{3}$/)) {
      const menu = await tool<Restaurant>("get_menu", { restaurant_id: query.restaurant.toUpperCase() });
      const choices = rank([menu], query, profile, favorite);
      state.query = query;
      state.choices = choices;
      return { text: choices.length ? "Here are my picks from " + menu.name + ". Which would you like?" :
        "No dishes match those filters. What should I change?", choices };
    }
    const usual = /\b(usual|favorite|favourite|last time)\b/.test(message) || (!query.dish && /\bagain\b/.test(message));
    if (usual && !favorite) return { text: "I don’t have a previous dish to suggest yet. What are you craving?" };
    if (usual) query.dish = favorite;
    if (state.query && !query.dish && !query.cuisine && !query.restaurant && /cheaper|faster|instead|under|below|within|only|without|spicier/.test(message)) {
      query = parseSearch(message, {}, state.query);
    }
    if (!query.dish && !query.cuisine && !query.restaurant && !query.diet && query.spice === undefined &&
      !query.max_price && !query.max_eta && !query.fastest && !query.cheapest && !query.min_rating &&
      !/recommend|suggest|surprise me|popular/.test(message)) {
      return { text: "What kind of food sounds good — a cuisine, a dish, or something within a budget?" };
    }
    if (query.quantity < 1 || query.quantity > 99) return { text: "How many servings would you like, from 1 to 99?" };
    if (query.max_price !== undefined && query.max_price < 1) return { text: "What budget should I use in rupees?" };
    const { cuisine, diet, max_eta, min_rating } = query;
    const max_price = query.max_price === undefined ? undefined : Math.floor(query.max_price/query.quantity);
    const { restaurants } = await tool<{restaurants: Restaurant[]}>("search_restaurants",
      { cuisine, diet, max_eta, max_price, min_rating });
    let options = rank(restaurants, query, profile, favorite);
    const cart = await viewCart(db, owner);
    if (cart.restaurant_id) {
      const local = rank(restaurants.filter(r => r.id === cart.restaurant_id), query, profile, favorite);
      if (local.length) options = local;
    }
    state.choices = options;
    state.query = query;
    if (!options.length) return { text: "I couldn’t find a matching dish within your preferences. What would you like to change?" };
    const first = options[0];
    if (/^(?:please )?(?:add|order|get me|reorder)\b/.test(message) && query.dish &&
      !/\b(or|and|maybe|instead)\b|\?/.test(message) && options.every(c => c.name.split(" (")[0] === first.name.split(" (")[0]) &&
      (!cart.restaurant_id || cart.restaurant_id === first.restaurant_id)) {
      return add(first.id, query.quantity);
    }
    const remembered = favorite && options.some(c => c.name === favorite);
    return { text: (remembered ? "I included " + favorite + " from your past orders. " : "") +
      (query.quantity > 1 ? "Prices are per dish for " + query.quantity + " servings. " : "") +
      "Which would you like to add?", choices: options };
  }

  try {
    await Promise.all([server.connect(remote), client.connect(local)]);
    const reply = await respond();
    await db.query("UPDATE genie_state SET context=$2,updated_at=now() WHERE user_id=$1", [owner, JSON.stringify(state)]);
    return { ...reply, cart: await viewCart(db, owner), favorite: (await account(db, owner)).favorite };
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}
