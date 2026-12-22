import type { PoolClient } from "pg";
import { AuthError } from "../auth";
import { travelMinutes } from "./catalog";

async function lockCart(db: PoolClient, owner: string) {
  const cart = await db.query("SELECT id FROM carts WHERE user_id=$1 FOR UPDATE", [owner]);
  if (!cart.rowCount) throw new AuthError(404, "Cart not found");
}

export async function viewCart(db: PoolClient, owner: string) {
  const { rows } = await db.query(`
    SELECT r.id AS restaurant_id,r.name AS restaurant,r.is_closed,r.lat,r.lng,r.city,
      lower(p.city)=lower(r.city) AS local,p.address,d.id,d.name,d.price,d.prep_minutes,c.quantity
    FROM cart_items c JOIN dishes d ON d.id=c.dish_id
    JOIN restaurants r ON r.id=d.restaurant_id JOIN profiles p ON p.user_id=c.user_id
    WHERE c.user_id=$1 ORDER BY d.id FOR SHARE OF r,d,p`, [owner]);
  const first = rows[0];
  const available = !!first && rows.every(r =>
    r.restaurant_id === first.restaurant_id && !r.is_closed && r.local);
  const items = rows.map(({ id, name, price, quantity, prep_minutes }) =>
    ({ dish_id: id, name, price, quantity, prep_minutes, subtotal: price * quantity }));
  const travel = available ? travelMinutes(first.lat, first.lng, first.city, first.address) : null;
  return {
    restaurant_id: first?.restaurant_id ?? null, restaurant: first?.restaurant ?? null, items,
    total: items.reduce((sum, item) => sum + item.subtotal, 0), available,
    eta_minutes: travel === null ? null : travel + Math.max(...items.map(i => i.prep_minutes)),
  };
}

export async function changeCart(db: PoolClient, owner: string, mode: "add" | "set" | "clear",
  dishId?: string, quantity = 0) {
  await lockCart(db, owner);
  if (mode === "clear") {
    await db.query("DELETE FROM cart_items WHERE user_id=$1", [owner]);
  } else if (mode === "set" && quantity === 0) {
    await db.query("DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2", [owner, dishId]);
  } else {
    const { rows: [dish] } = await db.query(`
      SELECT r.id,r.is_closed FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
      JOIN profiles p ON lower(p.city)=lower(r.city)
      WHERE p.user_id=$1 AND d.id=$2 FOR SHARE OF r,d,p`, [owner, dishId]);
    if (!dish) throw new AuthError(404, "Dish unavailable in this city");
    if (dish.is_closed) throw new AuthError(409, "Restaurant closed");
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
  await db.query("UPDATE carts SET updated_at=clock_timestamp() WHERE user_id=$1", [owner]);
  return viewCart(db, owner);
}

export async function checkout(db: PoolClient, owner: string) {
  await lockCart(db, owner);
  const cart = await viewCart(db, owner);
  if (!cart.items.length) throw new AuthError(409, "Empty cart");
  if (!cart.available) throw new AuthError(409, "Restaurant closed or unavailable");
  const { rows: [order] } = await db.query(`
    INSERT INTO orders(user_id,restaurant_id,items,total,eta_minutes)
    VALUES ($1,$2,$3,$4,$5)
    RETURNING id,restaurant_id,items,total::float8 AS total,eta_minutes,status,placed_at`,
    [owner, cart.restaurant_id, JSON.stringify(cart.items), cart.total, cart.eta_minutes]);
  await changeCart(db, owner, "clear");
  return order;
}
