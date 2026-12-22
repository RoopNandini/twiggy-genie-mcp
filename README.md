# Twiggy + Genie MCP Commerce

Twiggy is a food-ordering API that searches restaurant menus, manages individual carts, and simulates delivery. Its checkout flow verifies dietary restrictions and requires a short-lived confirmation tied to the exact order a customer reviewed.

The local API runs on **Next.js, TypeScript, and PostgreSQL**. Python loads the catalog and runs HTTP regression tests. The sample dataset contains 120 restaurants and 3,000 dishes across six Indian cities.

**Current scope** — The REST API supports ordering from search through cancellation. Orders are simulated. The Genie chat interface and MCP transport are not available yet.

## Local setup

Install Node.js 22.9 or later, npm, Python 3.10 or later, and PostgreSQL with the `createdb` utility. Start PostgreSQL before running the commands below.

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r py/requirements.txt
cp -n .env.example .env
createdb -h localhost twiggy
```

Skip `createdb` if the database exists. The default `DATABASE_URL` connects to the local `twiggy` database as your OS user. Adjust it in `.env` if needed. Use a role without superuser or `BYPASSRLS` privileges to exercise PostgreSQL row-level security. Keep credentials out of Git.

```sh
npm run db:migrate
python py/seed.py
npm run dev
```

The loader downloads [Twiggy v1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip), verifies the archive checksum, and caches it under `data/`. Repeating the import with unchanged data should report `changed=0` for each table.

## Try an order

With the server running, open a second terminal. Create a test customer in Bengaluru, add a Mysore Masala Dosa, and inspect the preview.

```sh
API=http://localhost:3000/api
TOKEN=$(curl -fsS "$API/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')

twiggy_api() {
  curl -fsS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"
}

twiggy_api -d '{"dish_id":"D0001","quantity":1}' "$API/cart"
PREVIEW=$(twiggy_api -X POST "$API/orders/preview")
printf '%s\n' "$PREVIEW" | python3 -m json.tool
```

The sample order totals ₹343. Review the items and amount before submitting the order. The preview expires after five minutes.

```sh
ID=$(printf '%s' "$PREVIEW" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).confirmation_id')
ORDER=$(twiggy_api -d "{\"confirmation_id\":\"$ID\"}" "$API/orders")
ORDER_ID=$(printf '%s' "$ORDER" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).id')
twiggy_api "$API/orders/$ORDER_ID" | python3 -m json.tool
unset TOKEN PREVIEW ID ORDER ORDER_ID API
unset -f twiggy_api
```

A successful request returns HTTP 201 and an order in the `PLACED` state. The final request retrieves the order with the same account’s bearer token.

## API reference

Send JSON request bodies. The first three routes issue bearer tokens. All other routes below require `Authorization: Bearer <token>`.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/signup` | Register with an email, a 12–256 character password and profile fields. Address is optional. |
| `POST /api/auth/login` | Exchange email and password for a new token. |
| `POST /api/eval/token` | Create a fresh test user from diet, allergens, city and budget. Returns `{"token":"…"}`. |
| `GET /api/profile`, `PUT /api/profile` | Read or replace address, city, diet, allergens and default_budget. |
| `GET /api/restaurants` | Search open restaurants in the profile city by cuisine, diet, min_price, max_price, min_rating and max_eta. |
| `GET /api/restaurants/{id}/menu` | List compatible dishes with prices and delivery estimates. |
| `GET /api/cart`, `DELETE /api/cart` | View or clear the current cart. |
| `POST /api/cart`, `PUT /api/cart` | Add or set a dish quantity. Setting zero removes the item. |
| `POST /api/orders/preview` | Review items, total, ETA, confirmation ID and expiry. |
| `POST /api/orders/reconfirm` | For orders above ₹2,000, submit the preview ID, explicit approval and exact total. |
| `POST /api/orders` | Consume a valid confirmation and place one simulated order. |
| `GET /api/orders/{id}` | Retrieve the current delivery stage. |
| `POST /api/orders/{id}/cancel` | Cancel before preparation starts. |

## Ordering rules

- **Diet and allergens.** The API supports `jain`, `veg`, `eggetarian` and `nonveg`. Search filters can narrow profile restrictions. The service rechecks each dish at checkout. Checks rely on dataset labels and cannot verify restaurant preparation practices.
- **Availability and ETA.** Each cart belongs to one restaurant. Checkout rejects closed restaurants. ETA combines the longest preparation time with estimated travel at 20 km/h. A coordinate address uses `latitude,longitude`. Other addresses use the city center.
- **Confirmation.** Every order requires a single-use `confirmation_id`. Cart edits invalidate the preview. Totals above ₹2,000 require a separate approval of the amount. The [checkout guide](docs/PHASE_3.md) includes the request format and error cases.
- **Delivery.** Tracking and cancellation calculate the current stage from database time. The simulator advances every 15 seconds from placed to accepted, preparing, out for delivery and delivered.
- **Catalog text.** The loader isolates descriptions in `raw_notes`. Commerce responses expose selected fields and reviewed product labels.

## Verification

Run TypeScript checks and integration tests against a dedicated database. Create `twiggy_test` once. The tests create and remove isolated schemas.

```sh
createdb -h localhost twiggy_test
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
npm run typecheck
npm run build
```

Run the HTTP regression suite against a running local server with the v1 catalog. It creates test accounts and simulated orders in the server's database.

```sh
.venv/bin/python -m unittest discover -s py/tests -v
```

## Documentation

- [Architecture and data boundaries](ARCHITECTURE.md)
- [Catalog ingestion](docs/PHASE_0.md)
- [Authentication and profile isolation](docs/PHASE_1.md)
- [Commerce API and delivery simulator](docs/PHASE_2.md)
- [Checkout guardrails](docs/PHASE_3.md)
