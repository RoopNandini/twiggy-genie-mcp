import { readFile } from "node:fs/promises";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(await readFile(new URL("../db/001_identity.sql", import.meta.url), "utf8"));
  console.log("Identity schema ready");
} finally {
  await client.end();
}
