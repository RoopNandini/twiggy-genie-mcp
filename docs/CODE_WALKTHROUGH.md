# How Twiggy works

Start with [one order from click to delivery](START_HERE.md). This longer guide explains two parts of that journey in detail. How does a dish get into PostgreSQL? How does the server remember which customer has a ₹500 budget?

Use the table below to jump to a question. The early examples focus on identity and ingestion. Later migrations extend the same tables. Function names are the best landmarks when line numbers change.

| If you want to understand… | Start here |
|---|---|
| What runs when you type a command | [1. The three entry points](#1-the-three-entry-points) |
| What gets saved for one person | [2. Follow a budget of 500 rupees](#2-follow-a-budget-of-500-rupees) |
| Every part of `db/001_identity.sql` | [3. Read the identity migration](#3-read-the-identity-migration) |
| The files under `src/app` | [4. From a URL to a function](#4-from-a-url-to-a-function) |
| How JSON becomes a profile | [5. Reading and checking input](#5-reading-and-checking-input) |
| Registration, passwords, login and tokens | [6. Creating and recognizing a user](#6-creating-and-recognizing-a-user) |
| Database connections, profile changes and ownership | [7. Reading and changing your own rows](#7-reading-and-changing-your-own-rows) |
| Python, the ZIP file and catalog SQL | [8. From a ZIP file to a dish](#8-from-a-zip-file-to-a-dish) |
| What the identity tests prove | [9. Reading the tests](#9-reading-the-tests) |
| Configuration, dependencies and generated files | [10. The supporting files](#10-the-supporting-files) |
| What to run and how to interpret the result | [11. Try it locally](#11-try-it-locally) |

## 1. The three entry points

There is no single script that runs the whole repository. Each command starts a different program. All three can use the same PostgreSQL database, which keeps data on disk after a program exits.

```text
npm run db:migrate       npm run dev                          python py/seed.py
        │                     │                                      │
scripts/migrate.mjs      Next.js receives a request           read the Twiggy ZIP
        │                     ├─ Genie storefront                    │
SQL files in order            └─ API and MCP routes                  │
        │                               │                            │
        │                         src/domain/*.ts              py/schema.sql
        ▼                               ▼                            ▼
 ┌────────────────────────── PostgreSQL database ──────────────────────────┐
 │ identity tables                                      catalog tables    │
 │ users, profiles, bearer_tokens, carts, orders         restaurants       │
 │                                                      dishes, raw_notes │
 └────────────────────────────────────────────────────────────────────────┘
```

- A **migration** defines the structure that records must fit. The identity migration creates five tables and rules for accessing them. A fresh migration leaves those tables empty.
- The **web server** waits for requests. An API is a set of URLs a program can call. Sending a signup request creates records. Opening the home page only takes you to the Genie screen.
- The **seeder** creates the catalog tables and fills them with starting data. It exits when the import finishes. The web server never starts the seeder.

The storefront requests a personalized menu from [the catalog route](../src/app/api/genie/catalog/route.ts). The server checks the profile before returning dishes. To follow the same data into checkout, jump to [the order trace](START_HERE.md#follow-one-order).

## 2. Follow a budget of 500 rupees

Asha wants to try the API without creating a password. She sends an HTTP request. The **method** is the action, the **path** picks the endpoint, the **headers** describe the request, and the **body** carries the data. JSON is the text format used for these objects and lists.

```http
POST /api/eval/token HTTP/1.1
Content-Type: application/json

{"diet":"veg","allergens":[" Peanut ","peanut","Soy"],"city":" Pune ","budget":500}
```

Read this sequence once before opening the code. Watch how the same number changes names.

| Step | Code that runs | What happens to Asha's data |
|---|---|---|
| 1 | [`POST`](../src/app/api/eval/token/route.ts) → [`body`](../src/app/api/respond.ts) | The server reads the text into a JavaScript object. `budget` is the number 500. |
| 2 | [`preferences.parse`](../src/domain/auth.ts) | Checks that 500 is a positive integer. Cleans the city to `"Pune"` and the list to `["peanut","soy"]`. |
| 3 | [Eval route, lines 6–7](../src/app/api/eval/token/route.ts) | Copies 500 into `default_budget` and adds `address: ""`. |
| 4 | [`register`](../src/domain/auth.ts) → [`transaction`](../src/domain/db.ts) | Creates Asha's user, profile, cart and token record together. The profile holds the 500. |
| 5 | [`issue`](../src/domain/auth.ts) → [`respond`](../src/app/api/respond.ts) | After the writes commit, Asha receives HTTP 200 and an object shaped like `{"token":"…"}`. |
| 6 | [`GET /api/profile`](../src/app/api/profile/route.ts) | Asha sends the token back. The server finds her user ID, then reads her profile. |

### Picture the rows after step 5

A table is a collection of records with named columns. A **row** is one record. Below, `A` and `C1` stand for much longer identifiers generated by PostgreSQL. The token is a separate secret.

| Table | New rows | Selected values |
|---|---:|---|
| `users` | 1 | `id=A`, `email=NULL`, `password_hash=NULL` |
| `profiles` | 1 | `user_id=A`, `city=Pune`, `default_budget=500`, plus address, diet and allergens |
| `carts` | 1 | `id=C1`, `user_id=A` and a timestamp |
| `bearer_tokens` | 1 | A fingerprint of the token, `user_id=A` and a timestamp |
| `orders` | 0 | Nobody has placed an order. |

In step 6 the client puts the original token in the `Authorization` header. The response body is now the profile.

```json
{
  "address": "",
  "diet": "veg",
  "allergens": ["peanut", "soy"],
  "default_budget": 500,
  "city": "Pune"
}
```

**What if Ravi sends the exact same first request?** He gets his own ID, profile, cart and token. The code looks up a person by their token, never by matching preferences. Calling the eval endpoint again creates another account, so keep the first token if you want to revisit the first profile.

## 3. Read the identity migration

Open [`scripts/migrate.mjs`](../scripts/migrate.mjs) alongside [`db/001_identity.sql`](../db/001_identity.sql). JavaScript sends the SQL to PostgreSQL. PostgreSQL interprets the statements and keeps the resulting tables, indexes and policies after the script closes.

### How the SQL file starts running

1. [`package.json`](../package.json) maps `npm run db:migrate` to `node --env-file-if-exists=.env scripts/migrate.mjs`. Node can read settings from the root `.env`. The script also works with an already exported `DATABASE_URL`.
2. Lines 1–6 import the file reader and PostgreSQL driver, check the address and connect one `pg.Client`. A missing address stops the script before it tries to connect.
3. The loop reads the identity schema, the catalog schema, then the commerce, confirmation, Genie and group migrations. Each path is resolved relative to the script. Tables must exist before later files can reference them.
4. The script prints `Database schemas ready` on success. The `finally` block closes the connection even if a SQL file fails.

### Lines 1 and 54 · Why the file starts and ends with a command

`BEGIN` starts a **transaction**, a group of changes that succeed or fail together. `COMMIT` makes those changes permanent. An error that prevents the commit leaves no partially applied migration when the connection closes.

`CREATE TABLE IF NOT EXISTS` skips an existing table of that name. Running the file again also recreates the policies below. **Editing a column definition in this file and rerunning it will not change that column on an existing table.** An existing table needs a change such as `ALTER TABLE` in a migration.

### Lines 3–9 · Who is the user?

Read a column definition from left to right. For example, in `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, the column is named `id`, its type is `uuid`, it uniquely identifies a row, and PostgreSQL generates a value when the insert leaves it out.

| SQL | Meaning in this project |
|---|---|
| `uuid PRIMARY KEY` | A UUID is an identifier such as `712cf583-889f-465d-ad9a-e8b2565c47fa`. A primary key must be unique and present. |
| `email text UNIQUE` | Two rows cannot have the same non-null email. Multiple eval users can each have `NULL`. The API lowercases email before inserting it. |
| `password_hash text` | A signup stores a salt and the result of processing the password. Eval users leave this field unset. |
| `created_at timestamptz NOT NULL DEFAULT now()` | PostgreSQL records a point in time using the transaction start time by default. `NOT NULL` prevents a missing value. |
| `CHECK (...)` | PostgreSQL checks the condition when a row is inserted or changed, including writes made outside the API. |

Line 8 compares **two yes/no answers**. `NULL` means a value is absent. An empty string `''` is a present string of length zero.

```sql
CHECK ((email IS NULL) = (password_hash IS NULL))
```

| Email | Password hash | Comparison | Result |
|---|---|---|---|
| Missing | Missing | true = true | Allowed for eval |
| Present | Present | false = false | Allowed for signup |
| Present | Missing | false = true | Rejected |
| Missing | Present | true = false | Rejected |

The check enforces the pair. Email format and password length are checked separately in TypeScript.

### Lines 11–18 · What does this user prefer?

```sql
user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE
```

This one line answers three questions.

- **Whose profile?** `REFERENCES users` points to the primary key `users.id`. This is a **foreign key**. A profile for a nonexistent user would fail.
- **How many?** Making `user_id` the profile's primary key permits at most one profile per user. The registration code supplies the first one. SQL alone would allow a user with no profile.
- **What happens if the user is deleted?** `ON DELETE CASCADE` also deletes the dependent profile. Deleting a profile does not delete its user. The other identity tables use the same parent-to-child rule.

The remaining columns are the five fields returned by the profile endpoint.

| Column | What PostgreSQL accepts |
|---|---|
| `address` | Required text. The default `''` lets the user start without a delivery address. |
| `diet` | One of `veg`, `jain`, `eggetarian`, `nonveg`. |
| `allergens` | `text[]` is a list of strings. `'{}'` is the SQL array literal for an empty list, shown as `[]` in JSON. |
| `default_budget` | A positive integer in rupees. The example stores 500 here. |
| `city` | Required text with something left after trimming surrounding spaces. The check tests the value. The API does the actual trimming before storage. |

### Lines 20–25 · Which user presented this token?

`bearer_tokens` connects each token fingerprint to exactly one user. The fingerprint, called a **digest**, is stored as binary data (`bytea`). `octet_length(token_hash) = 32` checks its byte count. It is the primary key, so PostgreSQL can look up the digest directly.

The same user can have several token rows because `user_id` has no uniqueness rule here. The extra index `bearer_tokens_user` helps PostgreSQL find all tokens for one user, including during a cascading delete. An **index** gives PostgreSQL a way to locate matching rows without scanning the whole table. The digest lookup uses the primary key index.

### Lines 27–38 · Why two nearly identical tables?

| Table | Unique identifier | Rule on `user_id` | Consequence |
|---|---|---|---|
| `carts` | Cart `id` | `UNIQUE` | Asha gets at most one cart. |
| `orders` | Order `id` | Indexed, duplicates allowed | Several different orders could belong to Asha. |

Each row starts with an `updated_at` timestamp. The ownership tests change this field to prove that a write is allowed. [The commerce migration](../db/002_commerce.sql) adds a separate `cart_items` table and extends orders with prices, purchased items and delivery status.

### Lines 40–54 · Why the loop and all the quotes?

Suppose a developer writes `SELECT * FROM profiles` and forgets to filter by owner. **Row-level security (RLS)** lets PostgreSQL limit the result to rows matching the current user's ID when the policy is active.

Lines 41–53 generate the same policy for three tables. Here is the important part as it would look for just `profiles`, with the string escaping removed for reading.

```sql
CREATE POLICY own_rows ON profiles
  USING (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid);
```

Read the comparison from the inside out.

1. [`setOwner`](../src/domain/db.ts) has put Asha's verified ID into a temporary PostgreSQL setting called `twiggy.user_id` for this transaction.
2. `current_setting('twiggy.user_id', true)` reads that setting as text. Here `true` means “return NULL if the setting is missing.”
3. `nullif(value, '')` also turns an empty string into `NULL`. That avoids trying to convert an empty string into a UUID.
4. `::uuid` converts the text to the same type as the row's `user_id`.
5. `user_id = ...` compares the row's owner with Asha. Only a true result passes. A missing setting matches nobody.

| Operation while acting as Asha | Check that matters | Outcome |
|---|---|---|
| Read Asha's profile | `USING` on the existing row | Visible |
| Read Ravi's profile | `USING` on the existing row | Invisible |
| Change Asha's city | `USING` on the old row and `WITH CHECK` on the proposed row | Allowed if the new row is valid and still hers |
| Try to insert a row belonging to Ravi | `WITH CHECK` on the proposed row | Rejected |
| Delete Ravi's row | `USING` on the existing row | No matching row |

These examples describe the policy assuming ordinary table permissions. The API has no profile delete endpoint.

Now read the surrounding code in [the migration](../db/001_identity.sql).

| Lines | What the syntax does |
|---|---|
| 41–43 | `DO $$ ... $$` runs a block of PostgreSQL's procedural language once. `DECLARE t text` creates a local variable. This inner `BEGIN` opens the block inside the existing transaction. |
| 44 | `FOREACH` assigns `profiles`, then `carts`, then `orders` to `t`. |
| 45–46 | `format` inserts the table name using `%I`, which quotes an SQL identifier when needed. `EXECUTE` runs the resulting statement. `ENABLE` turns on RLS. `FORCE` subjects the ordinary table owner to it too. |
| 47–51 | Drop the old policy if present, then create it again. The policy is written inside an SQL string, so `''twiggy.user_id''` becomes `'twiggy.user_id'` and four quotes become two. |
| 52–54 | Finish the loop and block, then commit the migration. |

**Where does that protection stop?** The loop covers only profiles, carts and orders. The server first needs to look up an email or token to discover who is calling. The `users` and `bearer_tokens` tables sit outside this policy. The database trusts the server to set the right ID. Superusers and roles with `BYPASSRLS` skip these policies. The application also filters its queries by owner.

## 4. From a URL to a function

Next.js uses the folders inside `src/app` to decide which file handles a URL. Read `src/app/api/auth/signup/route.ts` by dropping `src/app` and `route.ts`. That leaves `/api/auth/signup`. Next.js calls the exported function whose name matches the HTTP method.

A `.ts` file contains TypeScript. A `.tsx` file can also contain JSX, the HTML-like expressions React uses to describe what to render. A `page.tsx` supplies a screen, and a `route.ts` supplies a response directly.

| File | When it runs | What it produces |
|---|---|---|
| [`layout.tsx`](../src/app/layout.tsx) | When rendering pages | `metadata.title` sets the title. `Layout` places the selected page, called `children`, inside `<html lang="en"><body>`. `ReactNode` describes renderable content. |
| [`page.tsx`](../src/app/page.tsx) | Visit `/` | `Home` calls `redirect("/genie")`. |
| [`genie/page.tsx`](../src/app/genie/page.tsx) | Visit `/genie` | Loads the session and cart, then coordinates Explore, chat, orders and preferences. |
| [`api/route.ts`](../src/app/api/route.ts) | `GET /api` | Returns the service name, phase marker and model configuration flag without querying PostgreSQL. |
| [`mcp/route.ts`](../src/app/mcp/route.ts) | `POST /mcp` | Checks the bearer token before handling a Model Context Protocol request. [Eight tools](../src/mcp/server.ts) share the commerce services. |
| [`api/eval/token/route.ts`](../src/app/api/eval/token/route.ts) | `POST /api/eval/token` | Creates a fresh user from preferences. Returns 200 with a token. |
| [`api/auth/signup/route.ts`](../src/app/api/auth/signup/route.ts) | `POST /api/auth/signup` | Creates an account from credentials and profile fields. Returns 201 with a token. |
| [`api/auth/login/route.ts`](../src/app/api/auth/login/route.ts) | `POST /api/auth/login` | Checks credentials for an existing user. Returns 200 with a new token. |
| [`api/profile/route.ts`](../src/app/api/profile/route.ts) | `GET` or `PUT /api/profile` | Reads or replaces the authenticated user's profile. Both return 200 with the five fields on success. |

[`api/respond.ts`](../src/app/api/respond.ts) is a helper imported by the identity routes. Its name creates no URL. The files in `src/domain` hold logic shared by those routes and the tests.

## 5. Reading and checking input

### Decode the short TypeScript functions

Here is the entire body of [the login handler](../src/app/api/auth/login/route.ts).

```ts
return respond(async () => login(loginInput.parse(await body(request))));
```

You can mentally expand that one line like this.

```ts
return respond(async () => {
  const data = await body(request);
  const checked = loginInput.parse(data);
  return login(checked);
});
```

- `import` brings a name from another file into scope. `export` makes it available to other files. `@/domain/auth` resolves to `src/domain/auth.ts`. A path starting with `../` goes up one folder.
- `async () => { ... }` defines a function to run later, called a **callback**. `respond` calls it inside a `try` block so it can translate errors into HTTP responses.
- An `async` function returns a **Promise**, representing a future result or error. `await` pauses this function until the operation finishes. The server can still handle other work.
- `const` gives a value a local name. `return` sends a result to the caller. `throw` interrupts the normal path and passes an error to a surrounding `catch`.

### What makes an input valid?

[`body`](../src/app/api/respond.ts) converts JSON text to a value. Valid JSON can still contain the wrong fields. For example, `{"budget":"500"}` is legal JSON with a string where the API expects a number.

[`auth.ts`, lines 6–22](../src/domain/auth.ts) uses **Zod**, a library that checks actual values when the server runs. TypeScript checks the program while developing it. It cannot inspect tomorrow's HTTP request. `z.strictObject` also rejects unexpected fields such as a client-supplied `user_id`.

| Field | Rule and transformation |
|---|---|
| `diet` | Exactly `veg`, `jain`, `eggetarian` or `nonveg`. An API request with `"egg"` fails. |
| `city` | Trim outer whitespace, then require 1–100 characters. Capitalization is preserved. |
| `allergens` | An array of at most 64 entries before deduplication. Each entry uses the city text length rule, then becomes lowercase. `new Set(tags)` removes duplicates, `[...]` makes an array again, and `.sort()` orders it. An empty array is fine. |
| `budget` or `default_budget` | Integer from 1 through 2,147,483,647, the upper limit of the SQL `integer` column. |
| `address` | Trim outer whitespace and allow up to 500 characters. An empty string is valid. |
| `email` | Trim, lowercase, limit to 254 characters, then check email syntax. |
| `password` | 12–256 characters. Spaces and case are preserved. |

The four schemas reuse these rules.

| Schema | Fields it takes |
|---|---|
| `preferences` for eval | `diet`, `allergens`, `city`, `budget` |
| `profileInput` | `.omit` removes `budget`. `.extend` adds `default_budget` using the same rule and `address` with a default of `""`. Profile PUT makes address mandatory. |
| `signupInput` | Extends the profile with `email` and `password`. Address may be omitted here. |
| `loginInput` | Only `email` and `password`. |

Now look at [the eval route](../src/app/api/eval/token/route.ts).

```ts
const { budget, ...profile } = preferences.parse(await body(request));
return register({ ...profile, address: "", default_budget: budget });
```

On the left of `=`, `...profile` **collects** the remaining fields after removing `budget`. Inside the second object, `...profile` **copies** those fields into the new object. The signup route uses the same technique to separate credentials from profile data. Neither route lets the caller choose who owns a profile.

### What happens when something goes wrong?

[`respond`, lines 12–24](../src/app/api/respond.ts) waits for the callback, turns its result into JSON and sets `Cache-Control: no-store` on these identity responses, including errors. Its default success code is 200. Signup passes 201 explicitly. [`AuthError`](../src/domain/auth.ts) carries a chosen HTTP status and message.

| HTTP status | JSON `error` value | How to interpret it |
|---|---|---|
| 400 | `Malformed JSON` | The body reader could not parse the text. |
| 400 | `Invalid input` | Zod rejected the fields, types or values. |
| 401 | `Invalid credentials` | A well-formed login failed the email or password check. |
| 401 | `Bearer token required` | The authorization header is missing or has the wrong format. |
| 401 | `Invalid bearer token` | The token has the expected shape, but its digest has no matching row. |
| 409 | `Email already registered` | The signup insert found an existing email. |
| 500 | `Internal error` | An unexpected exception occurred. The helper logs a general message and error name. Check the database connection and migration first. |

Order matters. A profile PUT with no token and broken JSON returns 401. The code checks identity before it reads that body. With a valid token the same broken JSON reaches the reader and returns 400.

## 6. Creating and recognizing a user

Open [`src/domain/auth.ts`](../src/domain/auth.ts). Three values are easy to confuse.

| Value | What it answers | Where it goes |
|---|---|---|
| User ID | Which person owns this row? | Generated by PostgreSQL and reused as a foreign key. |
| Password | Can someone log into this email account? | Supplied at signup and login. The database stores a salt and derived value. Eval users have neither. |
| Bearer token | Which account may this request act as? | The client presents the token. The database holds its digest and owner ID. Possession is enough to use it. |

### Registration · lines 48–69

`type Profile = z.output<typeof profileInput>` asks TypeScript for the shape after successful parsing. The `?` in `account?` means the second argument is optional. That lets eval and signup share `register`.

1. Start with `hash = null`. If the caller supplied an account, prepare the password value before borrowing a database connection.
2. Inside a transaction, insert the email and password value. `account?.email ?? null` uses `null` if the account or email is absent.
3. `ON CONFLICT (email) DO NOTHING RETURNING id` asks PostgreSQL to insert and return the new ID, or skip an email collision. A skipped insert gives `rowCount` zero, so the code throws 409. On success `rows[0].id` is the first returned row's ID.
4. Call `setOwner(db, id)` **before** writing the profile and cart. Their row policies need an owner for the insert checks.
5. Insert the profile and cart. Call `issue(db, id)` using the same connection. If any of these operations fails, the transaction rolls back the entire registration.

### Passwords and login · lines 30–35 and 71–81

At signup, `randomBytes(16)` produces a per-account random value called a **salt**. The code represents it as hexadecimal text. `derive` calls Node's `scrypt` with the password and salt to produce 64 bytes. `N`, `r` and `p` control its work and memory requirements, and `maxmem` sets a 64 MiB limit. The Promise wrapper translates the callback's error or key into a rejected or resolved Promise so the caller can use `await`.

The stored format is `salt:derivedValue`, both parts written in hex. At login the server can repeat the calculation with the saved salt, so it never needs to recover a password from the stored value.

1. Look up `id,password_hash` by the normalized email. `const { rows: [user] } = ...` extracts the first row into `user`. It is `undefined` when nothing matched.
2. Split the stored string on `:`. If the account is missing, the fallback supplies a random salt so the code still performs the derivation.
3. If the user is missing, `!user || ...` stops the comparison early. Otherwise `Buffer.from(hash, "hex")` restores the saved bytes and `timingSafeEqual` compares them with the freshly derived bytes. Both failure paths return the same 401 message.
4. Success calls `issue` for the existing ID. A second login adds a token. The existing profile, cart and earlier token remain.

### Issuing a token · lines 37–46

```text
32 random bytes → base64url text (43 characters) ─────→ client receives { token }
                           │
                           └─ SHA-256 of that text ──→ database stores 32 bytes + user ID
```

`digest` hashes the exact token text. The server looks it up again by applying the same operation to the text received later. A token carries no embedded profile data. The application learns the owner from the matching database row.

The password and token have different jobs. The password is chosen by a person and processed using scrypt. The token is generated randomly by the server and looked up by its SHA-256 digest. This version has no automatic expiry, logout endpoint, rate limiting or password recovery. Deleting a token row invalidates that token. Keep real tokens out of logs, screenshots and Git.

## 7. Reading and changing your own rows

### Why every step uses the same connection

[`src/domain/db.ts`](../src/domain/db.ts) is the shared database helper.

- **Lines 1–8.** `pool()` checks `DATABASE_URL`. A pool is a collection of reusable connections. `globalThis` holds the pool for this JavaScript environment. `??=` creates one only when none is stored yet. The type assertion tells TypeScript about the optional `twiggyPool` property.
- **Lines 10–23.** `transaction<T>` borrows one connection, runs `BEGIN`, waits for `work(db)`, commits and returns the result. `T` means it can preserve whatever result type the callback produces. On failure it runs `ROLLBACK` and throws the error again. `finally` releases the connection back to the pool.
- **Lines 25–28.** `setOwner` calls `set_config('twiggy.user_id', $1, true)`. The last `true` here means “only for this transaction.” A later request reusing this connection does not inherit Asha's ID.

The setting belongs to that database connection. Running the profile query on another connection would lose the transaction's owner setting. This explains why helpers pass `db` down through the callbacks.

### How a bearer header becomes a user ID

[`authorize` and `authenticated`](../src/domain/auth.ts) find the caller. This is authentication. Queries and database policies decide which rows the caller can access. This is authorization.

1. Read `Authorization: Bearer <token>`. In the regular expression, `^` and `$` anchor the whole value, `Bearer ` includes one space, and `[\w-]{43}` matches 43 letters, digits, underscores or hyphens. The `i` flag permits different capitalization of “Bearer”. The captured token keeps its original case.
2. `.exec(...)` returns the match or `null`. The ending `?.[1]` picks the first captured group if there was a match. A missing match produces the first 401 before opening a transaction.
3. Hash the token and look up its digest in `bearer_tokens` using the connection pool. An unknown digest returns 401.
4. The function returned by `authorize` starts a transaction, sets the owner and runs the requested work. The caller cannot choose the owner by supplying another profile ID.

### How GET and PUT use that ID

In [`api/profile/route.ts`](../src/app/api/profile/route.ts), `fields` names the five public profile columns. GET selects them with `WHERE user_id=$1`. PUT validates the complete replacement and runs the equivalent of this query.

```sql
UPDATE profiles
SET address=$2, diet=$3, allergens=$4, default_budget=$5, city=$6
WHERE user_id=$1
RETURNING address, diet, allergens, default_budget, city;
```

The dollar numbers are **parameters**. The driver sends the SQL and a list of values separately. Each number selects a position in that list, even when the numbers appear out of order in the SQL.

| Parameter | TypeScript value | Example for Asha's move |
|---|---|---|
| `$1` | `id` from authentication | Asha's UUID |
| `$2` | `p.address` | `"Example Road"` |
| `$3` | `p.diet` | `"veg"` |
| `$4` | `p.allergens` | `["peanut","soy"]` |
| `$5` | `p.default_budget` | `500` |
| `$6` | `p.city` | `"Delhi"` |

`RETURNING` sends the saved fields back in the same query. `result.rows[0]` becomes the response object. Sending only `{"city":"Delhi"}` fails validation because PUT replaces all five fields.

### Why knowing a cart ID is insufficient

[`ownedRecord`](../src/domain/ownership.ts) is an internal function used by tests. `as const` keeps the fixed mapping of `cart` to `carts` and `order` to `orders`. `keyof typeof tables` restricts the TypeScript argument to those two keys. The table name comes from that mapping. The record ID and owner are bound as query parameters.

Both operations contain `WHERE id=$1 AND user_id=$2`. Suppose Asha requests Ravi's cart. The cart ID matches, but the owner comparison fails. The query returns no rows and `rows[0] ?? null` yields `null`.

- `read` selects the ID and timestamp.
- `touch` sets `updated_at=clock_timestamp()` to the current time and returns both fields. This small change lets a test demonstrate write access without implementing checkout.

## 8. From a ZIP file to a dish

Start at the bottom of [`py/seed.py`](../py/seed.py), lines 119–125. Python defines the functions above this block first. The `if __name__ == "__main__"` guard runs the import workflow when you execute the script directly. Importing the module from another Python file only makes its definitions available.

```py
catalog = normalize(*dataset())
connection = connect()
try:
    seed(connection, catalog)
finally:
    connection.close()
```

The `*` unpacks the three lists returned by `dataset()`. The first line is equivalent to reading `restaurants, dishes, intents = dataset()` and then calling `normalize(restaurants, dishes, intents)`. The database connection opens only after these checks finish.

### Lines 1–37 · Read a known version of the dataset

`ROOT` starts from the location of `seed.py` and moves up from the file through `py/` to the repository root. The constants specify the download URL, expected SHA-256 fingerprint, local ZIP path and allowed catalog allergen labels.

1. `dataset()` reads the cached ZIP if it exists. Otherwise `urlopen` uses a 60-second timeout and reads up to 5,000,000 bytes.
2. `hashlib.sha256(blob).hexdigest()` computes the file fingerprint. If it differs from the pinned value, the function raises `ValueError` before opening the archive or touching PostgreSQL. A bad cache fails again until you move it aside.
3. The script creates the cache directory if needed and saves the verified bytes on the first run.
4. `io.BytesIO` lets `ZipFile` read the bytes like a file. `json.loads` converts the three named JSON entries into Python lists of dictionaries. The ZIP stays compressed on disk.

The loader checks the number of sample requests. [The evaluation harness](../py/evals.py) reads the same archive and runs those 40 requests plus five targeted cases. [The eval token endpoint](../src/app/api/eval/token/route.ts) creates a fresh account for each case.

### Lines 40–78 · Change the data into the shape the tables expect

`clean(value)` splits text on whitespace and joins the pieces with one space. For example, `"  Masala   Dosa "` becomes `"Masala Dosa"`.

| Lines | What `normalize` checks or changes | Why |
|---|---|---|
| 45–46 | Exactly 120 restaurants, 3,000 dishes and 40 intents | Catches a wrong or incomplete dataset version. |
| 47–50 | Build a set of IDs, compare its size with the list, then check the entire ID against a pattern | A set removes duplicates. Restaurant IDs must look like `R001` and dish IDs like `D0001`. |
| 51–52 | Count dishes grouped by `restaurant_id` using `Counter`. Compare with a dictionary assigning 25 to every known restaurant. | The total could be 3,000 even if one restaurant had 24 dishes and another had 26. This catches that and unknown IDs. |
| 54–60 | `.pop("description", None)` removes each description. Save nonempty descriptions with their IDs in `notes`. Clean names. | Source text can contain instructions. The catalog and future model inputs should stay separate from it. |
| 61–66 | Require a boolean `is_open`, remove it, invert it into `is_closed`, and clean and title-case city and cuisine. | An open restaurant ends up with `is_closed = false`. |
| 67–73 | Remove `veg_type` and `jain_friendly` and compute one `diet`. The Jain flag must be a boolean. Only a dish with `veg_type` equal to `veg` can have that flag set to true. | The database stores a single diet label per dish. |
| 74–78 | Clean allergen labels, lowercase them, replace spaces with underscores, remove duplicates, validate and sort. Return the three table lists. | `tags <= ALLERGENS` asks whether every tag belongs to the allowed set. |

The function changes the original dictionaries in memory. Fetch fresh input before normalizing again because `.pop()` has removed the source keys.

Here are three real records from the pinned ZIP. Each row shows the source flags and the value stored in `dishes.diet`.

| ID | Dish | `veg_type` | `jain_friendly` | Stored diet | Price |
|---|---|---|---|---|---:|
| D0001 | Mysore Masala Dosa | veg | false | veg | ₹343 |
| D0003 | Rava Upma | veg | true | jain | ₹343 |
| D0056 | Egg Fried Rice | egg | false | eggetarian | ₹277 |

Two values that look different can be compatible. A vegetarian profile can eat a `jain` dish. The saved allergen `tree nut` matches the catalog tag `tree_nut`. See `diets`, `tags` and `blocked` in [safety.ts](../src/domain/commerce/safety.ts). An unknown tag blocks the dish.

### Lines 81–89 · Connect to PostgreSQL

`load_dotenv` reads the root `.env`. `urlsplit` separates the database address into its parts. Python accepts the `postgres` and `postgresql` schemes, requires a database name and rejects URL query options. `unquote` decodes escaped values. The defaults are the current OS username, host `localhost` and port `5432`. `PG_SOCKET` can supply a Unix socket path to the Python driver.

### Lines 92–116 · Create tables and write rows

The first SQL inside the transaction comes from [`py/schema.sql`](../py/schema.sql). It defines three tables independently of the identity migration.

| Table | Columns and constraints |
|---|---|
| `restaurants`, lines 1–12 | Text ID, name, city, cuisine, latitude from −90 to 90, longitude from −180 to 180, rating from 0 to 5, opening hours as text, closed flag and price band from 1 to 4. |
| `dishes`, lines 14–24 | Text ID, restaurant ID, name, diet, allergen array, spice level from 0 to 5, positive integer price in rupees, positive integer prep time in minutes and rating from 0 to 5. |
| `raw_notes`, lines 26–30 | Source ID and original description. The distinct R and D prefixes let both kinds of ID share this table. `REVOKE ALL ... FROM PUBLIC` removes privileges granted to everyone. The owner can still read it. |

`dishes.restaurant_id` references `restaurants.id`, so the loader writes restaurants first. A useful way to see that relationship is to join a dish to its restaurant. Run this SQL in a database where you have seeded the catalog.

```sql
SELECT d.id, d.name, r.name AS restaurant, d.diet, d.price
FROM dishes AS d
JOIN restaurants AS r ON r.id = d.restaurant_id
WHERE d.id IN ('D0001','D0003','D0056')
ORDER BY d.id;
```

`d` and `r` are short local names for the two tables. For D0001, the stored restaurant ID is R001. The join finds R001 and displays **Chaat Hub 1** alongside **Mysore Masala Dosa**. D0003 shares R001. D0056 belongs to **Royal Point 3**.

Inside `seed()`, the loop writes one table at a time. These four expressions explain how one query handles an entire list.

1. `json.dumps(rows)` turns Python dictionaries into JSON text. `:rows` is a bound value in the Python driver. The table and column names come from the fixed mapping in the script.
2. `jsonb_populate_recordset(NULL::{table}, CAST(:rows AS jsonb))` asks PostgreSQL to turn the array into rows matching the named table's column types. `NULL::{table}` describes the row type. It does not insert an extra empty row.
3. `ON CONFLICT (id) DO UPDATE` means insert a new ID or update the existing row. This is an **upsert**. `current_row` names the stored row. `excluded` names the proposed row. The generated assignments look like `name=excluded.name`.
4. `WHERE current_row IS DISTINCT FROM excluded` skips a matching row whose values have stayed the same. Running the same import twice leaves the same data, a property called **idempotence**. Rows absent from the archive are left alone.

`db.row_count` counts inserted or updated rows for that statement. The next query counts all rows and distinct IDs in the table. On a fresh database, two successful runs give these results.

| Table | Total | Unique IDs | First run changed | Second run changed |
|---|---:|---:|---:|---:|
| restaurants | 120 | 120 | 120 | 0 |
| dishes | 3,000 | 3,000 | 3,000 | 0 |
| raw_notes | 120 | 120 | 120 | 0 |

Counts print **before** the final commit. If a later statement fails, `ROLLBACK` undoes earlier writes in this run even if a count was printed. The bare `raise` passes the error back to the caller. The outer `finally` closes the connection.

## 9. Reading the tests

[`tests/identity.test.ts`](../tests/identity.test.ts) calls the route functions directly using JavaScript `Request` objects and a real PostgreSQL database. It needs neither a running Next.js server nor the ZIP.

### How the tests keep their data separate

- **Lines 1–19.** Several files export a function called `POST`. Imports such as `POST as signup` give each one a local name. Here `issue` means the eval route. The private `issue` inside `auth.ts` has a different job. The file requires `TEST_DATABASE_URL` and creates a random schema name.
- **Lines 21–33.** A PostgreSQL schema is a named area inside a database. The test sets `search_path` so unqualified names like `users` resolve inside that area. The `before` hook creates it and runs the migration twice to catch rerun errors. The `after` hook closes the pool, drops that schema and its contents, and closes the setup connection.
- **Lines 35–52.** `prefs` is input and `profile` is the expected response. `request` builds a request with an optional token. `fresh` checks that the eval route returns status 200 and only a token field, then returns the token.

### What the five cases check

| Lines | Test | What would cause it to fail? |
|---|---|---|
| 54–66 | Two eval calls run concurrently with `Promise.all`. Check different tokens, distinct owners in the digest lookup, budget mapping, rejection of an extra ID, and independent edits. | Asha's edit also changes Ravi's city, for example. |
| 68–75 | Reject invalid diet, negative budget, wrong allergen type, blank city, extra owner field, broken JSON, missing token and fabricated token. | A made-up token with the right length is accepted. |
| 77–92 | Sign up, repeat the email, try a wrong password, log in with lowercase email, check the new token and original profile, then inspect the password column. | A duplicate signup succeeds or the stored string contains the submitted password. |
| 94–118, cart | Find B's existing cart, try A's read and touch, then verify B can still read and touch it. | A can access the cart by ID alone. |
| 94–118, order | Insert an order for B in the test, then repeat the same ownership checks. | A can alter B's order timestamp. |

The last two tests also call `row_security_active`. When true, they deliberately omit the application owner filter and expect zero rows for A. A privileged role may skip this extra check. Use an ordinary role without `BYPASSRLS` to exercise both checks.

**What the tests leave out.** The helper labels requests with bodies as POST even when the test calls `PUT(request(...))` directly. That works because the test already selected the function. These tests exercise handler logic and SQL. They cannot catch a wrong URL or method in a real client. The HTTP exercise below covers that distinction.

## 10. The supporting files

### How to read the configuration

| File | What to look for |
|---|---|
| [`.env.example`](../.env.example) | `postgresql://localhost:5432/twiggy` means PostgreSQL on this machine, port 5432, database `twiggy`. Copy the example into private `.env` for local settings. The URL points to a database that must already exist. |
| [`package.json`](../package.json) | `scripts` maps npm commands to executables. `next` handles pages and routes, `react` and `react-dom` render UI, `pg` talks to PostgreSQL and `zod` checks inputs. Development tools include TypeScript, `tsx` for running TypeScript tests and `@types/*` for library type information. |
| [`package-lock.json`](../package-lock.json) | npm's generated record of resolved dependencies. The empty package key represents this project. Other keys describe installed packages, their exact versions, download locations, integrity values and dependencies. Some entries apply only to certain operating systems or processors. `npm ci` uses this file to reproduce the install. |
| [`py/requirements.txt`](../py/requirements.txt) | Pins `pg8000` for PostgreSQL access and `python-dotenv` for loading environment variables. Python's standard library handles the ZIP, JSON, HTTP download and hashing. |
| [`.gitignore`](../.gitignore) | Excludes local credentials, ZIPs, packages, caches and build output from ordinary Git staging. `!.env.example` makes the sample an exception. Keep secrets out of tracked source files too. |
| [`ARCHITECTURE.md`](../ARCHITECTURE.md) | Design decisions about catalog checks, untrusted descriptions and identity boundaries. |
| [`README.md`](../README.md), [Phase 0](PHASE_0.md), [Phase 1](PHASE_1.md) | Setup, a catalog exercise and a two-user API exercise. |

Next.js loads root environment files for the web server. The standalone migration uses Node's environment-file flag. Python uses `load_dotenv`. The test command requires an explicit test URL. If one program works and another fails, check which database each one is using.

### What `tsconfig.json` controls

[`tsconfig.json`](../tsconfig.json) tells TypeScript how to read the project.

- `strict` enables stricter checking. `noEmit` lets the compiler report errors while Next.js handles the application build. `skipLibCheck` skips checking declaration files themselves. `incremental` saves work for later checks.
- `target` sets ES2020 as the language target. `lib` supplies types for browser APIs, iterable browser collections and newer JavaScript APIs. `jsx: react-jsx` selects React's JSX transform.
- `module` and `moduleResolution` use modern imports and bundler-style lookup. `paths` maps `@/*` to `./src/*`. `esModuleInterop` helps with imports from CommonJS packages. `resolveJsonModule` allows imports of JSON files.
- `allowJs` allows JavaScript participation. `isolatedModules` checks for code that would be difficult to transpile one file at a time. The Next.js plugin provides framework-aware editor support.
- `include` selects source, tests and generated Next.js types. `exclude` leaves `node_modules` out of the initial source scan.

### Which files can I skip while learning?

`node_modules/` and `.venv/` hold installed dependencies. `.next/` holds generated Next.js output. `next-env.d.ts` brings generated framework types into TypeScript. `tsconfig.tsbuildinfo` caches compiler information. `data/` stores the archive. The empty files [`src/domain/.gitkeep`](../src/domain/.gitkeep) and [`py/tests/.gitkeep`](../py/tests/.gitkeep) let Git keep directories. `AGENTS.md` gives coding assistants project instructions. None of these is an application entry point.

## 11. Try it locally

Use the project root for the commands below. The [README setup](../README.md#local-setup) covers installing dependencies, preparing `.env` and creating a local PostgreSQL database. Use a development database for the examples. The eval exercise leaves a real profile and token record in it.

| Command | What it does | What success tells you |
|---|---|---|
| `npm run typecheck` | Runs `tsc --noEmit` | The TypeScript checks pass. |
| `npm run db:migrate` | Applies all schemas in order | The database structure is ready. Run the seeder to populate menus. |
| `npm run dev` | Starts the Next.js development server | You can send HTTP requests to the printed address. |
| `npm run build` | Runs `next build --webpack` | Next.js can produce a production build. |
| `npm start` | Runs `next start` after a build | Serves the built application. Stop the dev server first if both use the same port. |
| `python py/seed.py` | Runs the catalog import with the Python environment active | After successful completion you can query restaurants and dishes. |
| `npm test` with `TEST_DATABASE_URL` | Runs `tsx --test tests/*.test.ts` | The identity handlers and database worked together for the tested cases. |

### Experiment A · Separate the web server from the database

After migration, run `npm run dev` in one terminal. In another, use the address Next.js printed. These examples assume port 3000.

```sh
curl -i http://localhost:3000/api
curl -i http://localhost:3000/api/profile
curl -i -X POST http://localhost:3000/mcp
```

Expect **200**, **401**, then **401**. The service metadata is public. Both protected routes reject the missing bearer token before a database lookup. The next experiment writes and reads rows.

### Experiment B · Save and change the budget

Run this in the second terminal. The shell stores the returned token in a variable. The Node command reads JSON from the pipe and extracts only its `token` field.

```sh
API=http://localhost:3000/api
TOKEN=$(curl -fsS "$API/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":[" Peanut ","peanut","Soy"],"city":" Pune ","budget":500}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
curl -fsS "$API/profile" -H "Authorization: Bearer $TOKEN"
```

Compare the result with [Asha's first profile](#2-follow-a-budget-of-500-rupees). Now change the budget to ₹650. Keep the other fields because PUT replaces the profile.

```sh
curl -fsS -X PUT "$API/profile" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"address":"","diet":"veg","allergens":["peanut","soy"],"city":"Pune","default_budget":650}'
curl -fsS "$API/profile" -H "Authorization: Bearer $TOKEN"
unset TOKEN API
```

Both responses should show `default_budget` equal to 650. The last GET proves a separate request can read the saved change. `unset` clears your shell variables. The account and token row persist. For two users, follow [the Asha and Ravi exercise](PHASE_1.md#4-prove-it-with-two-users).

### Experiment C · Run the automated checks

Use a dedicated local test database. Create it once if needed, then repeat the second command whenever you want to run the tests.

```sh
createdb -h localhost twiggy_test
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
```

Look for zero failures. The full suite includes identity, commerce, safety and Genie tests. To check the catalog, run the seeder twice and compare [the catalog counts](#8-from-a-zip-file-to-a-dish).

### If the result surprises you

| Symptom | First place to look |
|---|---|
| The page loads but eval returns 500 | Check the server's `DATABASE_URL`, database availability and whether the migration ran against that database. |
| Signup succeeds but profile PUT returns 400 | Include `address` even if empty. Use `default_budget` and send all five fields. Omit email, password and user ID. |
| A SQL console shows zero profiles after a successful signup | Check the database and role. With active RLS a separate console has no request owner set. Read through the authenticated API. |
| Logging in with an eval account fails | Eval accounts have no email or password. Use the original token or create a password account through signup. |
| The ZIP checksum fails | Move the cached file aside and rerun the loader. Confirm any upstream dataset change before changing the expected digest. |
| The catalog is populated but Genie shows no menu | Inspect `GET /api/genie/catalog` in Network. A 401 means the session needs attention. An empty list can result from the city, open status, diet or allergen filters. Clear on-screen filters before debugging SQL. |

**A final way to check your understanding.** After experiment B, which rows changed when the budget went from 500 to 650? Only one existing profile row. The same token located the same user. The cart, orders, password data and all 3,000 dishes were untouched.
