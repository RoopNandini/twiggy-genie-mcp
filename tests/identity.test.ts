import { strict as assert } from "node:assert";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { before, after, test } from "node:test";
import { Client } from "pg";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as login } from "../src/app/api/auth/login/route";
import { POST as issue } from "../src/app/api/eval/token/route";
import { GET, PUT } from "../src/app/api/profile/route";
import { authenticated } from "../src/domain/auth";
import { pool } from "../src/domain/db";
import { ownedRecord } from "../src/domain/ownership";

if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to a local test database");
const schema = "test_" + randomUUID().replaceAll("-", "");
const url = new URL(process.env.TEST_DATABASE_URL);
const admin = new Client({ connectionString: url.href });
url.searchParams.set("options", "-c search_path=" + schema);
process.env.DATABASE_URL = url.href;

before(async () => {
  await admin.connect();
  await admin.query("CREATE SCHEMA " + schema);
  const sql = await readFile("db/001_identity.sql", "utf8");
  await pool().query(sql);
  await pool().query(sql);
});

after(async () => {
  await pool().end();
  await admin.query("DROP SCHEMA " + schema + " CASCADE");
  await admin.end();
});

const prefs = { diet: "veg", allergens: ["peanut"], city: "Pune", budget: 500 };
const profile = { address: "", diet: "veg", allergens: ["peanut"], city: "Pune", default_budget: 500 };

function request(data?: unknown, token?: string) {
  return new Request("http://localhost/", {
    method: data === undefined ? "GET" : "POST",
    headers: token ? { authorization: "Bearer " + token } : {},
    body: JSON.stringify(data),
  });
}

async function fresh() {
  const response = await issue(request(prefs));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(Object.keys(result), ["token"]);
  return result.token as string;
}

test("eval creates independent identities, maps budget and persists only token digests", async () => {
  const [a,b] = await Promise.all([fresh(), fresh()]);
  assert.notEqual(a,b);
  const hashes = [a,b].map(token => createHash("sha256").update(token).digest());
  const result = await pool().query("SELECT DISTINCT user_id FROM bearer_tokens WHERE token_hash IN ($1,$2)", hashes);
  assert.equal(result.rowCount, 2);
  assert.deepEqual(await (await GET(request(undefined, a))).json(), profile);
  const edit = { ...profile, address: "Example Road", city: "Delhi", diet: "jain" };
  assert.equal((await PUT(request({ ...edit, user_id: result.rows[1].user_id }, a))).status, 400);
  assert.equal((await PUT(request(edit, a))).status, 200);
  assert.deepEqual(await (await GET(request(undefined, a))).json(), edit);
  assert.deepEqual(await (await GET(request(undefined, b))).json(), profile);
});

test("invalid input and missing or fabricated credentials are rejected", async () => {
  for (const patch of [{ diet: "egg" }, { budget: -1 }, { allergens: "soy" }, { city: " " }, { user_id: "x" }]) {
    assert.equal((await issue(request({ ...prefs, ...patch }))).status, 400);
  }
  assert.equal((await issue(new Request("http://localhost/", { method: "POST", body: "{" }))).status, 400);
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(undefined, "x".repeat(43)))).status, 401);
});

test("signup, duplicate email, wrong password and login with a new token", async () => {
  const account = { email: "Test@example.com", password: randomUUID() };
  const input = { ...profile, ...account };
  const response = await signup(request(input));
  assert.equal(response.status, 201);
  const original = await response.json();
  assert.equal((await signup(request(input))).status, 409);
  assert.equal((await login(request({ ...account, password: randomUUID() }))).status, 401);
  const logged = await login(request({ ...account, email: account.email.toLowerCase() }));
  assert.equal(logged.status, 200);
  const { token } = await logged.json();
  assert.notEqual(token, original.token);
  assert.deepEqual(await (await GET(request(undefined, token))).json(), profile);
  const stored = await pool().query("SELECT password_hash FROM users WHERE email=$1", [account.email.toLowerCase()]);
  assert.ok(!stored.rows[0].password_hash.includes(account.password));
});

for (const kind of ["cart", "order"] as const) {
  test("A cannot read or modify B's " + kind + " even with its exact ID", async () => {
    const a = request(undefined, await fresh());
    const b = request(undefined, await fresh());
    const id = await authenticated(b, async (db, owner) => {
      const sql = kind === "cart" ? "SELECT id FROM carts WHERE user_id=$1"
        : "INSERT INTO orders(user_id) VALUES ($1) RETURNING id";
      return (await db.query(sql, [owner])).rows[0].id;
    });
    const before = await ownedRecord(b, kind, id, "read");
    assert.equal(before.id, id);
    assert.equal(await ownedRecord(a, kind, id, "read"), null);
    assert.equal(await ownedRecord(a, kind, id, "touch"), null);
    assert.deepEqual(await ownedRecord(b, kind, id, "read"), before);
    assert.equal((await ownedRecord(b, kind, id, "touch")).id, id);
    await authenticated(a, async db => {
      const table = kind === "cart" ? "carts" : "orders";
      const active = await db.query("SELECT row_security_active($1::regclass) AS enabled", [table]);
      if (active.rows[0].enabled) {
        assert.equal((await db.query(`SELECT * FROM ${table} WHERE id=$1`, [id])).rowCount, 0);
        assert.equal((await db.query(`UPDATE ${table} SET updated_at=now() WHERE id=$1`, [id])).rowCount, 0);
      }
    });
  });
}
