import { Pool, type PoolClient } from "pg";

const globalDb = globalThis as typeof globalThis & { twiggyPool?: Pool };

export function pool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  return globalDb.twiggyPool ??= new Pool({ connectionString: process.env.DATABASE_URL });
}

export async function transaction<T>(work: (db: PoolClient) => Promise<T>) {
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

// Local to this transaction so a pooled connection cannot retain a prior identity.
export async function setOwner(db: PoolClient, id: string) {
  await db.query("SELECT set_config('twiggy.user_id', $1, true)", [id]);
}
