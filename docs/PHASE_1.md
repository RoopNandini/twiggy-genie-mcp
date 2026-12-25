# Phase 1 · How does Twiggy know which profile is mine?

Imagine Asha and Ravi both request vegetarian food in Pune with a ₹500 budget. Their preferences are identical. If Asha changes her city to Delhi, what keeps Ravi's profile in Pune?

By the end of this walkthrough, you should be able to answer that question using one line of TypeScript, one SQL query and one test.

## A 30-minute reading plan

Open the guide beside the code in VS Code. Use **Cmd+P** to open a file by name and **F12** on a function to jump to its definition. Before each jump, predict what goes in and what comes back.

| Time | Open | Question to answer |
|---|---|---|
| 5 min | [Eval route](../src/app/api/eval/token/route.ts) | Where does the incoming budget go? |
| 10 min | [Auth functions](../src/domain/auth.ts) and [database schema](../db/001_identity.sql) | What gets stored when Asha gets a token? |
| 5 min | [Profile route](../src/app/api/profile/route.ts) and [database helper](../src/domain/db.ts) | Where does the user ID come from? |
| 10 min | [Integration tests](../tests/identity.test.ts) and the exercise below | How can you prove that the profiles stay separate? |

If you're new to the repository, the [Phase 0 guide](PHASE_0.md) explains how folders become URLs and how database keys connect records. The catalog loader and the identity API run separately. You can do this exercise without loading the restaurant dataset.

## 1. Follow Asha's first request

A client sends `POST /api/eval/token` with this JSON.

```json
{"diet":"veg","allergens":[" Peanut ","peanut"],"city":"Pune","budget":500}
```

Next.js maps the URL to [src/app/api/eval/token/route.ts](../src/app/api/eval/token/route.ts) and calls its exported `POST` function. These two lines do most of the work.

```ts
const { budget, ...profile } = preferences.parse(await body(request));
return register({ ...profile, address: "", default_budget: budget });
```

Read the first line from the inside out.

1. `await body(request)` waits for [the JSON reader](../src/app/api/respond.ts). Malformed JSON produces HTTP 400.
2. `preferences.parse(...)` runs the Zod rules in [auth.ts](../src/domain/auth.ts). It checks the diet, city, allergens and budget at runtime. The two peanut entries become one lowercase label. Unexpected fields like `user_id` are rejected.
3. `{ budget, ...profile }` takes out the value 500 and groups the remaining fields into a new object called `profile`.
4. `{ ...profile, address: "", default_budget: budget }` copies those fields into the shape the database expects. The address starts empty because the eval request has no address.
5. `register(...)` creates the records. The surrounding `respond` helper turns the returned object into JSON and sets `Cache-Control: no-store`.

**Predict before continuing.** If Ravi sends the same body, does the server look for an existing profile with those preferences?

## 2. Watch the database writes

Find `register` in [auth.ts](../src/domain/auth.ts). It always inserts a new user. PostgreSQL generates a fresh ID. The eval route supplies no account credentials, so email and password hash are both empty in the database (`NULL`). Ravi gets a different ID even if every preference matches.

```text
users.id
  ├── profiles.user_id       one profile per registered user
  ├── carts.user_id          one empty cart created at registration
  ├── bearer_tokens.user_id  one token record per issuance
  └── orders.user_id         zero orders at registration
```

[db/001_identity.sql](../db/001_identity.sql) defines these tables. [scripts/migrate.mjs](../scripts/migrate.mjs) runs that SQL when you type `npm run db:migrate`. The migration creates the empty tables. A signup or eval request inserts the records.

[transaction](../src/domain/db.ts) borrows a connection from a pool, a set of connections the app can reuse. It runs the writes between `BEGIN` and `COMMIT`. If the cart insert fails, `ROLLBACK` undoes the user and profile inserts too. The `finally` block returns the connection to the pool.

### What does the client receive?

The `issue` function generates a random token. The client receives `{"token":"…"}` and PostgreSQL stores its SHA-256 digest alongside the user ID. Each request needs the original token. Keep it out of screenshots, logs and Git. This version has no automatic token expiry.

| Entry point | What it does | Success |
|---|---|---|
| [POST /api/eval/token](../src/app/api/eval/token/route.ts) | Creates a fresh user from four preferences | 200 and token |
| [POST /api/auth/signup](../src/app/api/auth/signup/route.ts) | Accepts email, password, diet, allergens, city, default_budget and optional address. Stores a salted scrypt password hash. | 201 and token |
| [POST /api/auth/login](../src/app/api/auth/login/route.ts) | Checks email and password, then issues a new token for the existing user | 200 and token |

Signup requires a 12–256 character password. A duplicate email returns 409. Incorrect credentials return 401. Login keeps the original profile and cart.

## 3. Follow the token back to the profile

**Authentication** answers “Who is making this request?” **Authorization** answers “Which records may they access?”

```text
GET /api/profile + Authorization: Bearer <token>
  → authenticated() hashes the supplied token
  → bearer_tokens lookup returns Asha's user_id
  → setOwner() sets the transaction's database identity
  → the profile query selects Asha's row
  → the response contains the five profile fields
```

In the [profile route](../src/app/api/profile/route.ts), find `async (db, id) =>`. This is a function passed to `authenticated`. After verifying the token, the helper calls it with a database connection and the ID it looked up. The browser never chooses that ID.

```sql
SELECT address, diet, allergens, default_budget, city
FROM profiles WHERE user_id=$1
```

The driver binds `$1` to that verified ID. The same condition protects profile updates. `PUT` replaces all five fields, so include the address even if it is empty.

There is a second check in Postgres. Search the migration for `own_rows`. Row-level security limits which rows an ordinary database role can see or change. The third argument `true` in `set_config` keeps the identity local to the transaction. Ravi can safely reuse the same connection later. Superusers and roles with BYPASSRLS skip this database check, so the explicit ownership filters still matter.

## 4. Prove it with two users

Follow [local setup](../README.md#local-setup) through the migration and start `npm run dev`. In a second terminal, run the blocks below in order. Use a local development database. Each run creates two eval accounts that persist after the exercise.

```sh
API=http://localhost:3000/api
new_eval_token() {
  curl -fsS "$API/eval/token" -H 'Content-Type: application/json' \
    -d '{"diet":"veg","allergens":[" Peanut ","peanut"],"city":"Pune","budget":500}' \
    | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token'
}
ASHA=$(new_eval_token)
RAVI=$(new_eval_token)
```

First, predict the response without a token. Then try Asha's token.

```sh
curl -i "$API/profile"
curl -sS "$API/profile" -H "Authorization: Bearer $ASHA"
```

Expect HTTP 401 first. The second response should contain Pune, one peanut entry and `default_budget` equal to 500. Now move only Asha to Delhi.

```sh
curl -fsS -X PUT "$API/profile" -H "Authorization: Bearer $ASHA" \
  -H 'Content-Type: application/json' \
  -d '{"address":"","diet":"veg","allergens":["peanut"],"city":"Delhi","default_budget":500}'
curl -fsS "$API/profile" -H "Authorization: Bearer $RAVI"
unset ASHA RAVI API
unset -f new_eval_token
```

The update returns Delhi. Ravi's request still returns Pune. Clearing the shell variables removes the local copies of the tokens. It does not revoke them.

## 5. Read the tests as examples

Run the [test database setup](../README.md#verification) once. Then run the suite with your local test URL.

```sh
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
```

In [identity.test.ts](../tests/identity.test.ts), start with the first test. It calls the route functions directly and checks the same two-user scenario against PostgreSQL. The tests create and drop their own randomly named schema. Other tests cover invalid input, signup, duplicate email and login.

The loop at the bottom runs once for a cart and once for an order. Read it in three steps.

1. **Arrange.** Create two users and find a record belonging to B.
2. **Act.** Give A the exact record ID. Try reading it and updating its timestamp through [ownedRecord](../src/domain/ownership.ts).
3. **Assert.** Both attempts return `null`. B still sees the original record and can update it. When row security is active, the test also attempts queries without the explicit owner filter.

The timestamp change tests write access. There are no cart items, order transitions or MCP tools in this phase.

## 6. Explain it back without the code

Close the files and draw the two requests from memory. Then check these answers.

| Question | Answer to look for |
|---|---|
| Why does an identical eval request create a second user? | Each call inserts a user with a new database-generated ID. |
| How does the server recover the user without storing the original token? | It hashes the presented token and looks up the matching digest. |
| Why can't Asha change Ravi's profile by adding his ID to the JSON? | Strict validation rejects the extra field. The update uses the authenticated owner's ID. |
| What would you inspect if a test returned 401 rather than 400? | Start with the bearer header and token lookup. The profile PUT handler authenticates before parsing the body. |

## What if someone knows another customer’s order ID?

The two-user test checks both reads and writes. A PostgreSQL administrator can bypass row policies, so a test using that role alone cannot prove the database protection. Run the same test under an ordinary application role as a follow-up.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
