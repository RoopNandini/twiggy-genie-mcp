import { readFile } from "node:fs/promises";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  for (const file of ["db/001_identity.sql", "py/schema.sql", "db/002_commerce.sql", "db/003_confirmations.sql", "db/004_genie.sql", "db/005_groups.sql"]) {
    await client.query(await readFile(new URL("../" + file, import.meta.url), "utf8"));
  }
  console.log("Database schemas ready");
} finally {
  await client.end();
}
