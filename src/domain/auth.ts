import { coordinates } from "./location";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool, setOwner, transaction } from "./db";

const text = z.string().trim().min(1).max(100);
export const preferences = z.strictObject({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(text.toLowerCase()).max(64).transform(tags => [...new Set(tags)].sort()),
  city: text,
  budget: z.int().positive().max(2147483647),
});
const credentials = {
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(256),
};
export const loginInput = z.strictObject(credentials);
export const profileInput = preferences.omit({ budget: true }).extend({
  default_budget: preferences.shape.budget,
  address: z.string().trim().max(500).refine(value => coordinates(value) !== null).default(""),
});
export const signupInput = profileInput.extend(credentials);

export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key));
  });
}

function digest(token: string) {
  return createHash("sha256").update(token).digest();
}

async function issue(db: PoolClient, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query("INSERT INTO bearer_tokens(token_hash,user_id) VALUES ($1,$2)",
    [digest(token), userId]);
  return { token };
}

type Profile = z.output<typeof profileInput>;

export async function register(profile: Profile, account?: z.output<typeof loginInput>) {
  let hash = null;
  if (account) {
    const salt = randomBytes(16).toString("hex");
    hash = salt + ":" + (await derive(account.password, salt)).toString("hex");
  }
  return transaction(async db => {
    const result = await db.query(
      "INSERT INTO users(email,password_hash) VALUES ($1,$2) ON CONFLICT (email) DO NOTHING RETURNING id",
      [account?.email ?? null, hash]);
    if (!result.rowCount) throw new AuthError(409, "Email already registered");
    const id = result.rows[0].id;
    await setOwner(db, id);
    await db.query(`INSERT INTO profiles(user_id,address,diet,allergens,city,default_budget)
      VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, profile.address, profile.diet, profile.allergens, profile.city, profile.default_budget]);
    await db.query("INSERT INTO carts(user_id) VALUES ($1)", [id]);
    return issue(db, id);
  });
}

export async function login({ email, password }: z.output<typeof loginInput>) {
  return transaction(async db => {
    const { rows: [user] } = await db.query("SELECT id,password_hash FROM users WHERE email=$1", [email]);
    const [salt, hash] = user?.password_hash.split(":") ?? [randomBytes(16).toString("hex"), ""];
    const derived = await derive(password, salt);
    if (!user || !timingSafeEqual(derived, Buffer.from(hash, "hex"))) {
      throw new AuthError(401, "Invalid credentials");
    }
    return issue(db, user.id);
  });
}

// Authenticate protocol requests even when they only initialize or list tools.
// Each invocation receives its own transaction, including calls in a single batch.
export async function authorize(request: Request) {
  const token = /^Bearer ([\w-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new AuthError(401, "Bearer token required");
  const { rows: [owner] } = await pool().query<{ user_id: string }>(
    "SELECT user_id FROM bearer_tokens WHERE token_hash=$1", [digest(token)]);
  if (!owner) throw new AuthError(401, "Invalid bearer token");
  return <T>(work: (db: PoolClient, id: string) => Promise<T>) =>
    transaction(async db => {
      await setOwner(db, owner.user_id);
      return work(db, owner.user_id);
    });
}

export async function authenticated<T>(request: Request, work: (db: PoolClient, id: string) => Promise<T>) {
  const run = await authorize(request);
  return run(work);
}
