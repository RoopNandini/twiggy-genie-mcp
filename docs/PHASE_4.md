# Phase 4 · Twiggy over MCP

The same account can use the REST API and the Model Context Protocol (MCP) endpoint. Add a dish through one interface and the other sees it in the same Postgres cart.

## Follow a request

1. A client gets a bearer token from [the evaluation endpoint](../src/app/api/eval/token/route.ts), signup or login.
2. [The /mcp route](../src/app/mcp/route.ts) checks the request origin when present. [authorize](../src/domain/auth.ts) hashes the bearer token and resolves the account for each HTTP request, including initialization and tool discovery.
3. The route creates a fresh SDK server and [Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). Each POST carries an MCP message. The server uses JSON responses and keeps no transport session between requests. Authenticated GET and DELETE requests return 405. No separate SSE connection is needed.
4. [server.ts](../src/mcp/server.ts) registers eight tools. Each input is a strict Zod object. A caller cannot supply a user ID to select another account.
5. The request's authorized function starts a database transaction, sets the local owner and calls the shared TypeScript service. Errors roll back the transaction before the tool returns an error. Successful results are available as structuredContent and JSON text.

## Tool reference

| Tool | Arguments | Result |
|---|---|---|
| `search_restaurants` | Optional cuisine, diet, min_price, max_price, min_rating, max_eta | Matching open restaurants and dishes in the profile city |
| `get_menu` | restaurant_id | Compatible menu with prices and ETAs |
| `add_to_cart` | dish_id, optional quantity (1–99, defaults to 1) and restaurant_id | Updated cart. An inconsistent restaurant ID rolls back the edit. |
| `view_cart` | Empty object | Items, total, availability and ETA |
| `preview_order` | Empty object for a new preview | Snapshot, confirmation_id, expiry and requires_reconfirmation |
| `place_order` | confirmation_id | Simulated order and order_id |
| `track_order` | order_id | Current status, items, total and cancellation eligibility |
| `cancel_order` | order_id | Cancelled order or a rejection if preparation has begun |

All prices are integer rupees. ETA is in minutes. An authenticated tool failure has `isError: true`. Missing or invalid credentials return HTTP 401 before any tool runs.

## Verify with MCP Inspector

Complete [local setup](../README.md#local-setup), including the catalog seed, and leave the app running. In a second terminal at the repository root, run the following with the installed [Inspector CLI](https://github.com/modelcontextprotocol/inspector).

```sh
BASE=http://localhost:3000
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')

twiggy_inspect() {
  ./node_modules/.bin/mcp-inspector --cli "$BASE/mcp" --transport http \
    --header "Authorization: Bearer $TOKEN" --format json "$@"
}
twiggy_inspect --method tools/list --strict
twiggy_inspect --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001
twiggy_inspect --method tools/call --tool-name add_to_cart --tool-arg dish_id=D0001 quantity=1
twiggy_inspect --method tools/call --tool-name view_cart
twiggy_inspect --method tools/call --tool-name preview_order
```

The preview should show ₹343 and a confirmation ID. A preview leaves the cart intact. After reviewing the simulated order, pass its ID to place_order within five minutes. Replace the example marker before running the command.

```sh
twiggy_inspect --method tools/call --tool-name place_order --tool-arg confirmation_id=REPLACE_WITH_PREVIEW_ID
unset TOKEN BASE
unset -f twiggy_inspect
```

Use a disposable local account for these examples. The CLI receives the expanded token as an argument. Keep it out of screenshots and logs.

### Orders above ₹2,000

Six units of D0001 total ₹2,058. After previewing the cart, collect separate approval for that exact amount. Call preview_order again with all three fields below, replacing the marker with the original UUID.

```json
{
  "confirmation_id": "REPLACE_WITH_PREVIEW_ID",
  "confirmed": true,
  "confirmed_total": 2058
}
```

The second call records the approval without placing the order or extending the expiry. Call place_order with the same confirmation_id. A changed cart needs a fresh preview. See [checkout guardrails](PHASE_3.md) for the database checks.

## Automated checks

```sh
npm run test:mcp
```

[The HTTP tests](../tests/mcp.http.mjs) use a running seeded server, create disposable users and place simulated orders. They run Inspector discovery and a cart call, then exercise every tool with the SDK client. Set TWIGGY_URL for a different local port. The test script accepts only loopback URLs.

## How do we know a tool is safe to call?

A tool can appear in Inspector yet accept the wrong input or expose another account’s data. The HTTP suite calls tools with real test accounts. A next step is to run the same invalid requests through REST and MCP and compare the resulting cart state.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
