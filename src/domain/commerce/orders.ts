import type { PoolClient } from "pg";
import { labels } from "./labels";
import { AuthError } from "../auth";

const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

// Catch up from database time on every read or cancellation, even after a restart.
export async function tick(db: PoolClient, owner: string, id: string, cancel = false) {
  const { rows: [order] } = await db.query(`
    SELECT id,restaurant_id,items,total::float8 AS total,eta_minutes,status,placed_at,
      extract(epoch FROM clock_timestamp()-placed_at)::float8 AS elapsed
    FROM orders WHERE user_id=$1 AND id=$2 FOR UPDATE`, [owner, id]);
  if (!order) throw new AuthError(404, "Order not found");
  const { elapsed, ...snapshot } = order;
  // Orders placed before the label policy may still contain unreviewed names.
  for (const item of snapshot.items) item.name = labels.dish(item.name);
  const index = Math.min(stages.length - 1, Math.max(stages.indexOf(order.status), Math.floor(elapsed / 15)));
  const current = order.status === "CANCELLED" ? "CANCELLED" : stages[index];
  const allowed = current === "PLACED" || current === "ACCEPTED";
  const status = cancel && allowed ? "CANCELLED" : current;
  if (status !== order.status) {
    await db.query("UPDATE orders SET status=$3, updated_at=clock_timestamp() WHERE user_id=$1 AND id=$2",
      [owner, id, status]);
  }
  return { ...snapshot, status, can_cancel: allowed && !cancel };
}
