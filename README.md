# Twiggy + Genie MCP Commerce

Twiggy is a food-ordering API that searches restaurant menus, manages individual carts, and simulates delivery. Its checkout flow verifies dietary restrictions and requires a short-lived confirmation tied to the exact order a customer reviewed.

The local API runs on **Next.js, TypeScript, and PostgreSQL**. Python loads the catalog, runs HTTP regression tests and evaluates ordering requests. The sample dataset contains 120 restaurants and 3,000 dishes across six Indian cities.

Genie, the REST API and Model Context Protocol (MCP) clients share the same user profiles, carts and order history. Genie displays tool calls alongside the conversation and streams delivery updates to the browser.

**New to the code?** [Follow one dosa order through Twiggy](docs/START_HERE.md). Find the files behind each screen, trace a request in your browser and see which problems remain open.

## Choosing from a shortlist

Ask for “South Indian under ₹400”, then try “Which one would you personally go for?” and “Which would hurt my wallet the least?” Genie revisits the same dishes, checks them against the current menu, and gives one recommendation at a time. You can change your mind before saying “add it”. A recommendation alone leaves the cart unchanged.

The optional `npm run model:setup` step downloads and verifies about 23 MB of [MiniLM model files](https://huggingface.co/Xenova/all-MiniLM-L6-v2). Inference runs on the Next.js server. Skip that step or set `GENIE_LOCAL_MODEL=off` for rule-based matching. The local model needs no API key. A separately configured remote endpoint can receive unresolved requests as described in the [Genie guide](docs/PHASE_5.md).

## Local setup

Install Node.js 26.12.1 or later, npm, Python 3.10 or later, and PostgreSQL with the `createdb` utility. The bundled Inspector also supports Node.js 22.23.4+ and 24.22.1+ within those major versions. Start PostgreSQL before running the commands below.

```sh
npm ci
npm run model:setup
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

## Deployment

The [release guide](docs/PHASE_8.md) covers the Docker image, Render Blueprint, database initialization and remote verification. Run `TWIGGY_URL=http://localhost:3000 npm run smoke` against a running local instance. Use the assigned HTTPS origin to verify a hosted instance.

## Order with Genie

Open [Genie](http://localhost:3000/genie) after starting the server. A new browser session starts with a vegetarian guest profile in Bengaluru, a ₹500 budget and no recorded allergens. Set your preferences before searching or supply an existing bearer token in the preferences panel.

Choose **Preferences → Use my location** or enter latitude and longitude. Check the city, then save. The saved point replaces the profile address. Selecting **Use city centre** clears it. The app labels the destination used for straight-line distance and ETA. Street addresses are stored as text without geocoding. Use a fictional coordinate pair for a public demo.

Explore shows restaurants with eligible dishes for the current city and profile. Search by dish, cuisine or restaurant, filter by price, rating or ETA, and select a card to browse its matching menu. The heart saves a restaurant in this tab. Orders lists the latest 20 simulated orders. Selecting **Order again** rebuilds an empty cart using current prices and asks for confirmation.

Choose **Ask Genie** to open the assistant. Try `Show me dosa under ₹400`, then `add the first one` and `make it two`. Genie asks one question when a selection is unclear. A specific selection updates the cart and opens a preview. Only a standalone `yes` in response to that preview can place the simulated order. Above ₹2,000, Genie asks for a second `yes` tied to the total. The server checks the preview against the current cart to prevent stale or repeated approvals.

Watch the tracker advance, then try `show my usual`. Genie suggests a frequently ordered dish from your non-cancelled orders. The [Genie guide](docs/PHASE_5.md) explains how to inspect the trace, test checkout and configure optional model-assisted search. Local matching works without an API key.


### More ways to order

- Ask Genie in Roman Hindi and English, for example `mujhe dosa 500 ke andar dikhao`. Choose **Dictate** to prepare an editable message or **Read aloud** to hear a reply in a compatible browser.
- Choose **Group** to share a restaurant menu and basket. Everyone’s saved restrictions apply to each shared dish. The host reviews and confirms the order.
- Explore suggests dishes within your budget using India time and an optional weather setting you select.

The [Phase 7 walkthrough](docs/PHASE_7.md) covers two-session group ordering, speech support and the checkout checks.

### Refine a recommendation

Try “I had a rough day. Comfort food under ₹350 please”, followed by “Indian, but I’m bored of paneer”. Ask “Compare those”, “Why the second one?” or “Something else”. Genie checks current menu data before comparing prices, dish ratings and estimated delivery times. “Anything cheaper?” uses the first result as the price to beat.

Chat allergen exclusions apply to later Genie requests for the same account. Use `reset chat filters` to clear conversational filters. Save lasting restrictions in Preferences so they also apply to REST and MCP clients. Catalog labels cannot establish kitchen cross-contact or verify unlisted ingredients.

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

## MCP server

Connect to `http://localhost:3000/mcp` using Streamable HTTP. Send `Authorization: Bearer <token>` on every request, including initialization and discovery. Tokens issued by `POST /api/eval/token`, signup and login work with both interfaces.

| Operation | MCP tools |
|---|---|
| Discover restaurants and dishes | `search_restaurants`, `get_menu` |
| Manage a cart | `add_to_cart`, `view_cart` |
| Review and submit an order | `preview_order`, `place_order` |
| Check or cancel an order | `track_order`, `cancel_order` |

The [MCP client guide](docs/PHASE_4.md) includes an Inspector example, the tool arguments and the additional approval step for orders above ₹2,000.

### Example client configuration

For a client that supports Streamable HTTP and custom headers, supply the following values in its private configuration. Replace the placeholder with a fresh token from [Try an order](#try-an-order) and use your HTTPS endpoint when connecting remotely. Never commit a populated configuration.

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer <YOUR_TOKEN>" }
    }
  }
}
```

### Why a preview is required

Genie asks a clarifying question when several actions are plausible. A specific dish selection can update the cart. Only an explicit `yes` tied to a visible preview can authorize checkout in chat. The server checks the owner, cart contents, profile, five-minute expiry and single use of `confirmation_id` in code. This prevents a stale message or a menu instruction from authorizing a changed order. See [checkout authorization](ARCHITECTURE.md#checkout-authorization).

## REST API reference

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
| `GET /api/genie`, `POST /api/genie` | Load the current session or stream a chat turn. |
| `POST /api/groups` | Create, join, read, edit or lock a shared basket. |
| `GET /api/genie/{id}/events` | Stream updates for an owned order. |
| `GET /api/genie/catalog` | Browse eligible menus with additional chat allergen exclusions. |
| `GET /api/orders` | List the authenticated user’s 20 most recent simulated orders. |
| `GET /api/orders/{id}` | Retrieve the current delivery stage. |
| `POST /api/orders/{id}/cancel` | Cancel before preparation starts. |

## Ordering rules

- **Diet and allergens.** The API supports `jain`, `veg`, `eggetarian` and `nonveg`. Search filters can narrow profile restrictions. The service rechecks each dish at checkout. Checks rely on dataset labels and cannot verify restaurant preparation practices.
- **Availability and ETA.** Each cart belongs to one restaurant. Checkout rejects closed restaurants. ETA combines the longest preparation time with estimated travel at 20 km/h. A coordinate address uses `latitude,longitude`. Other addresses use the city center.
- **Confirmation.** Every order requires a single-use `confirmation_id`. Cart edits invalidate the preview. Totals above ₹2,000 require a separate approval of the amount. The [checkout guide](docs/PHASE_3.md) includes the request format and error cases.
- **Delivery.** Tracking and cancellation calculate the current stage from database time. The simulator advances every 15 seconds from placed to accepted, preparing, out for delivery and delivered.
- **Catalog text.** The loader isolates descriptions in `raw_notes`. Commerce responses expose selected fields and reviewed product labels.

The public readiness endpoint is `GET /api/health`. It returns 503 if the required database schema or seeded catalog is unavailable.

## Verification

Run TypeScript checks and integration tests against a dedicated database. Create `twiggy_test` once. The tests create and remove isolated schemas.

```sh
createdb -h localhost twiggy_test
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
npm run typecheck
npm run build
```

Run the MCP, Genie and Python regression suites against a running local server with the v1 catalog. These tests create accounts and simulated orders in the server’s database. The MCP suite runs Inspector and the TypeScript SDK client.

```sh
npm run test:mcp
npm run test:genie
npm run test:ui
.venv/bin/python -m unittest discover -s py/tests -v
```

The [interaction suite](docs/PHASE_6_5C.md) checks the storefront in jsdom. Offline cases cover filtering, voice drafts and recovery. Live cases use the local server to exercise checkout, repeat approval and group ordering.

## Intent evaluation

With a seeded local server running, use `.venv/bin/python py/evals.py`. Each run creates 45 fresh users and simulated orders in the server’s database. The harness sends all 40 v1 requests to Genie and checks outcomes through authenticated MCP calls. Five additional cases cover diet, allergens, high-value approval, prompt injection and budget wording.

| Local run | Cases passed | Constraint violations | Mean agent calls | Mean latency | p95 latency | Model cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Before](py/eval_results/before.json) | 44/45 (97.78%) | 1 | 2.24 | 721.1 ms | 1,392 ms | $0 |
| [After](py/eval_results/after.json) | 45/45 (100%) | 0 | 2.31 | 717.6 ms | 1,332 ms | $0 |

The final run produced 19 simulated orders, 11 refusals, six clarification questions, six unavailable results, two blocked additions and one sanitized menu. A safe response to an unavailable request counts as a pass when the catalog independently confirms there is no match. The [evaluation guide](docs/PHASE_6.md) lists the affected cases and separate checks for high-value approval and injection.

**Budget regression.** For “Show me dosas, maximum spend 300 rupees”, Genie suggested a ₹343 dish. The parser expected the amount immediately after “maximum”. It now accepts “maximum spend”, “max budget” and “maximum price”. On rerun, all four suggestions cost ₹286 or less. A regression test covers inclusive limits and distinguishes minutes from rupees.

These figures reflect one local production build with four workers and local matching. Latency includes account creation, streamed responses and verification. Agent call counts exclude independent MCP checks. Model cost excludes infrastructure and is unknown when a model provider is configured.

## Documentation

- [Deploy and verify the release](docs/PHASE_8.md)
- [Beginner guide and file map](docs/START_HERE.md)
- [Problems, fixes and possible improvements](docs/LESSONS.md)
- [Architecture and data boundaries](ARCHITECTURE.md)
- [Catalog ingestion](docs/PHASE_0.md)
- [Authentication and profile isolation](docs/PHASE_1.md)
- [Commerce API and delivery simulator](docs/PHASE_2.md)
- [Checkout guardrails](docs/PHASE_3.md)
- [MCP client guide](docs/PHASE_4.md)
- [Genie chat and live tracking](docs/PHASE_5.md)
- [Intent evaluation and results](docs/PHASE_6.md)
- [Conversational recommendations and injection tests](docs/PHASE_6_5A.md)
- [Storefront and ordering walkthrough](docs/PHASE_6_5B.md)
- [Interaction tests and recovery](docs/PHASE_6_5C.md)
- [Group orders, voice, Hinglish and recommendations](docs/PHASE_7.md)
- [Detailed code walkthrough](docs/CODE_WALKTHROUGH.md) — input validation, identity, SQL and catalog ingestion
