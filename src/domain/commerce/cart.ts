import { groupReview } from "./groupSafety";
import { createHash } from "node:crypto";
import { z } from "zod";
import { blocked, requireSafe } from "./safety";
import { labels } from "./labels";
import type { PoolClient } from "pg";
import { AuthError } from "../auth";
import { travelMinutes } from "./catalog";

async function lockCart(db: PoolClient, owner: string) {
  const cart = await db.query("SELECT id,revision FROM carts WHERE user_id=$1 FOR UPDATE", [owner]);
  if (!cart.rowCount) throw new AuthError(404, "Cart not found");
  return cart.rows[0];
}

async function readCart(db: PoolClient, owner: string, enforce: boolean) {
  const { rows } = await db.query(`
    SELECT r.id AS restaurant_id,r.name AS restaurant,r.is_closed,r.lat,r.lng,r.city,
      lower(p.city)=lower(r.city) AS local,p.address,p.diet AS user_diet,p.allergens AS user_allergens,
      d.diet,d.allergens,d.id,d.name,d.price,d.prep_minutes,c.quantity
    FROM cart_items c JOIN dishes d ON d.id=c.dish_id
    JOIN restaurants r ON r.id=d.restaurant_id JOIN profiles p ON p.user_id=c.user_id
    WHERE c.user_id=$1 ORDER BY d.id FOR SHARE OF r,d,p`, [owner]);
  if (enforce) rows.forEach(requireSafe);
  const first = rows[0];
  const available = !!first && rows.every(r =>
    r.restaurant_id === first.restaurant_id && !r.is_closed && r.local && !blocked(r));
  const items = rows.map(({ id, name, price, quantity, prep_minutes }) =>
    ({ dish_id: id, name: labels.dish(name), price, quantity, prep_minutes, subtotal: price * quantity }));
  const travel = available ? travelMinutes(first.lat, first.lng, first.city, first.address) : null;
  return {
    restaurant_id: first?.restaurant_id ?? null, restaurant: first ? labels.restaurant(first.restaurant) : null, items,
    total: items.reduce((sum, item) => sum + item.subtotal, 0), available,
    eta_minutes: travel === null ? null : travel + Math.max(...items.map(i => i.prep_minutes)),
  };
}

export function viewCart(db: PoolClient, owner: string) {
  return readCart(db, owner, false);
}

export async function changeCart(db: PoolClient, owner: string, mode: "add" | "set" | "clear",
  dishId?: string, quantity = 0) {
  await lockCart(db, owner);
  if (mode === "clear") {
    await db.query("UPDATE meal_groups SET state='open' WHERE host=$1 AND state='review'",[owner]);
    await db.query("DELETE FROM cart_items WHERE user_id=$1", [owner]);
  } else if ((await db.query("SELECT 1 FROM meal_groups WHERE host=$1 AND state='review'",[owner])).rowCount) {
    throw new AuthError(409,"Group locked. Clear your cart to reopen the group for edits.");
  } else if (mode === "set" && quantity === 0) {
    await db.query("DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2", [owner, dishId]);
  } else {
    const { rows: [dish] } = await db.query(`
      SELECT r.id,r.is_closed,d.diet,d.allergens,p.diet AS user_diet,p.allergens AS user_allergens
      FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
      JOIN profiles p ON lower(p.city)=lower(r.city)
      WHERE p.user_id=$1 AND d.id=$2 FOR SHARE OF r,d,p`, [owner, dishId]);
    if (!dish) throw new AuthError(404, "Dish unavailable in this city");
    if (dish.is_closed) throw new AuthError(409, "Restaurant closed");
    requireSafe(dish);
    const cart = await viewCart(db, owner);
    if (cart.restaurant_id && cart.restaurant_id !== dish.id) {
      throw new AuthError(409, "Clear the cart before switching restaurants");
    }
    const previous = cart.items.find(i => i.dish_id === dishId)?.quantity ?? 0;
    const next = mode === "add" ? previous + quantity : quantity;
    if (!Number.isInteger(next) || next < 1 || next > 99) throw new AuthError(400, "Invalid quantity");
    await db.query(`INSERT INTO cart_items(user_id,dish_id,quantity) VALUES ($1,$2,$3)
      ON CONFLICT (user_id,dish_id) DO UPDATE SET quantity=excluded.quantity`, [owner, dishId, next]);
  }
  await db.query("UPDATE carts SET revision=revision+1, updated_at=clock_timestamp() WHERE user_id=$1", [owner]);
  return viewCart(db, owner);
}

const highValue = 2000;
export const confirmation = z.strictObject({ confirmation_id: z.uuid() });
export const extraApproval = confirmation.extend({
  confirmed: z.literal(true),
  confirmed_total: z.int().positive(),
});

async function snapshot(db: PoolClient, owner: string) {
  const { revision } = await lockCart(db, owner);
  const cart = await readCart(db, owner, true);
  if (!cart.items.length) throw new AuthError(409, "Empty cart");
  if (!cart.available) throw new AuthError(409, "Restaurant closed or unavailable");
  // readCart holds shared locks on the profile and current catalog rows.
  const { rows: [profile] } = await db.query(
    "SELECT address,city,diet,allergens,default_budget FROM profiles WHERE user_id=$1", [owner]);
  const group = await groupReview(db,owner);
  const hash = createHash("sha256").update(JSON.stringify({ revision, cart, profile, group })).digest();
  return { cart, hash };
}

export async function preview(db: PoolClient, owner: string) {
  const { cart, hash } = await snapshot(db, owner);
  const { rows: [ticket] } = await db.query(`
    INSERT INTO order_confirmations(user_id,cart_hash) VALUES ($1,$2)
    RETURNING confirmation_id,expires_at`, [owner, hash]);
  return { ...cart, ...ticket, requires_reconfirmation: cart.total > highValue };
}

export async function reconfirm(db: PoolClient, owner: string, input: unknown) {
  const approval = extraApproval.parse(input);
  const { cart, hash } = await snapshot(db, owner);
  if (cart.total <= highValue || cart.total !== approval.confirmed_total) {
    throw new AuthError(409, "Total does not match a high-value preview");
  }
  const result = await db.query(`
    UPDATE order_confirmations SET reconfirmed_total=$4
    WHERE user_id=$1 AND confirmation_id=$2 AND cart_hash=$3
      AND expires_at>clock_timestamp() AND used_at IS NULL AND reconfirmed_total IS NULL`,
    [owner, approval.confirmation_id, hash, cart.total]);
  if (!result.rowCount) throw new AuthError(409, "Invalid or stale confirmation");
  return { confirmed_total: cart.total };
}

export async function checkout(db: PoolClient, owner: string, input: unknown) {
  const { confirmation_id } = confirmation.parse(input);
  const { cart, hash } = await snapshot(db, owner);
  // The authenticated transaction rolls consumption back if either write below fails.
  const consumed = await db.query(`
    UPDATE order_confirmations SET used_at=clock_timestamp()
    WHERE user_id=$1 AND confirmation_id=$2 AND cart_hash=$3 AND used_at IS NULL
      AND expires_at>clock_timestamp()
      AND ($4::bigint <= $5 OR reconfirmed_total=$4)`,
    [owner, confirmation_id, hash, cart.total, highValue]);
  if (!consumed.rowCount) throw new AuthError(409, "Invalid, stale or unapproved confirmation");
  const { rows: [order] } = await db.query(`
    INSERT INTO orders(user_id,restaurant_id,items,total,eta_minutes)
    VALUES ($1,$2,$3,$4,$5)
    RETURNING id,restaurant_id,items,total::float8 AS total,eta_minutes,status,placed_at`,
    [owner, cart.restaurant_id, JSON.stringify(cart.items), cart.total, cart.eta_minutes]);
  await db.query("UPDATE meal_groups SET state='ordered' WHERE host=$1 AND state='review'",[owner]);
  await changeCart(db, owner, "clear");
  return order;
}
