import { pool } from "@/domain/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let ready = false;
  try {
    const {rows:[row]} = await pool().query(`
      SELECT (SELECT count(*) FROM restaurants) >= 120
        AND (SELECT count(*) FROM dishes) >= 3000
        AND to_regclass('bearer_tokens') IS NOT NULL
        AND to_regclass('order_confirmations') IS NOT NULL
        AND to_regclass('genie_state') IS NOT NULL
        AND to_regclass('meal_picks') IS NOT NULL AS ready`);
    ready = row.ready === true;
  } catch { /* Keep database errors private. */ }
  return Response.json({ready}, {status: ready ? 200 : 503,headers:{"Cache-Control":"no-store"}});
}
