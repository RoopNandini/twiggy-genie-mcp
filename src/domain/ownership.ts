import { authenticated } from "./auth";

// Metadata only. No client-supplied owner or table name enters the query.
const tables = { cart: "carts", order: "orders" } as const;

export function ownedRecord(request: Request, kind: keyof typeof tables, id: string, action: "read" | "touch") {
  return authenticated(request, async (db, owner) => {
    const table = tables[kind];
    const query = action === "read"
      ? `SELECT id, updated_at FROM ${table} WHERE id=$1 AND user_id=$2`
      : `UPDATE ${table} SET updated_at=clock_timestamp() WHERE id=$1 AND user_id=$2 RETURNING id, updated_at`;
    const result = await db.query(query, [id, owner]);
    return result.rows[0] ?? null;
  });
}
