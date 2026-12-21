# Twiggy + Genie MCP Commerce

Start with the [Phase 0 walkthrough](docs/PHASE_0.md) for a file map, a worked example and verification steps.
Continue with the [Phase 1 walkthrough](docs/PHASE_1.md) to trace a token, read the SQL and test two users side by side.

Phase 1 adds account and eval identities to the Next.js API. The Python loader manages catalog data separately. Genie and MCP remain placeholders.

## Local setup

Use Node.js 22.9+, npm, Python 3.10+, and a running PostgreSQL server with the createdb utility. The default URL assumes your OS account can connect to localhost and create tables. Skip createdb if the database exists. Adjust the ignored .env for local credentials if needed.

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r py/requirements.txt
cp -n .env.example .env
createdb -h localhost twiggy
python py/seed.py
python py/seed.py
npm run db:migrate
npm run typecheck
npm run build
npm run dev
```

Open http://localhost:3000/genie or GET /api. POST /mcp intentionally returns 501.

## Check ingestion

The loader downloads [Twiggy v1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) into ignored data/, verifies SHA-256, and reads JSON in memory. Subsequent runs use the verified cache. If the cache is corrupt, move it aside and retry. Review any upstream change before updating the digest.

On a fresh database, both runs should report equal total and unique counts of 120 restaurants, 3000 dishes and 120 raw_notes. The second should show changed=0 throughout. The 40 intents remain in the archive. See [architecture](ARCHITECTURE.md) for data handling.

Keep credentials in .env or environment variables. Only .env.example belongs in Git. Ignore patterns cannot detect secrets embedded in code.

## Phase 1 · Accounts and profiles

Run `npm run db:migrate` after setting DATABASE_URL in .env. This creates the identity tables independently of the catalog. For database-level isolation, use a non-superuser without BYPASSRLS.

| API | Input | Success |
|---|---|---|
| POST /api/auth/signup | email, password (12–256 characters), diet, allergens, city, default_budget and optional address | 201 with token |
| POST /api/auth/login | email and password | 200 with a new token |
| POST /api/eval/token | diet, allergens, city and budget | 200 with a token for a fresh user |
| GET /api/profile | Bearer header | Current profile |
| PUT /api/profile | Bearer header and all five profile fields including address | Replaced profile |

Use JSON. Diet must be veg, jain, eggetarian or nonveg. Budgets are positive integer rupees. The profile uses default_budget. The eval endpoint accepts budget and starts with an empty address. Allergen labels are trimmed, lowercased and deduplicated.

With the server running, try a request without printing the bearer token.

```sh
TOKEN=$(curl -fsS http://localhost:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
curl -fsS http://localhost:3000/api/profile -H "Authorization: Bearer $TOKEN"
unset TOKEN
```

Run integration tests on a dedicated local test database. Create it once. Tests create a randomly named schema and remove it at the end. They do not need the dataset.

```sh
createdb -h localhost twiggy_test
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
```

The isolation tests use record IDs directly through the ownership service. Cart and order HTTP operations are outside this phase.
