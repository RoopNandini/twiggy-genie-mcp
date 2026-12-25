import { authenticated } from "@/domain/auth";
import { checkout } from "@/domain/commerce/cart";
import { tick } from "@/domain/commerce/orders";
import { labels } from "@/domain/commerce/labels";
import { body, respond } from "../respond";

export function GET(request: Request) {
  return respond(() => authenticated(request, async (db, owner) => {
    const { rows } = await db.query(
      `SELECT o.id, r.name FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
       WHERE o.user_id=$1 ORDER BY o.placed_at DESC, o.id LIMIT 20`, [owner]);
    const history = [];
    for (const row of rows) {
      const order = await tick(db, owner, row.id);
      history.push({ ...order, restaurant: labels.restaurant(row.name) });
    }
    return history;
  }));
}

export function POST(request: Request) {
  return respond(() => authenticated(request, async (db, owner) => checkout(db, owner, await body(request))), 201);
}
