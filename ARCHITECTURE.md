# Twiggy + Genie architecture

The TypeScript app reserves src/app/api for HTTP routes, src/app/mcp for the protocol endpoint, src/app/genie for the UI and src/domain for shared services. The Python process owns catalog ingestion. It uses DATABASE_URL from the environment or root .env. PG_SOCKET optionally supplies a local Unix socket path.

## Catalog integrity

The loader verifies the archive digest before extracting three named JSON entries in memory. It checks cardinality, unique source IDs, restaurant references and 25 dishes per restaurant. PostgreSQL enforces numeric ranges, required fields, primary keys and the menu foreign key. A single transaction applies the schema and upserts changed records by original ID. Failures roll back the import. Unrelated rows are never deleted.

City and cuisine use title case. is_closed inverts the source is_open flag. Prices are integer rupees and prep times are minutes. The source contains spice level zero, so the accepted range is 0–5. Jain-friendly vegetarian dishes use the more specific jain label and remain vegetarian. Egg dishes use eggetarian. Allergen tags are validated, deduplicated and sorted.

## Untrusted text

All source descriptions go to raw_notes keyed by the globally distinct R and D identifiers. Neither catalog table has a description column. This avoids relying on a blacklist of known attacks. Keep raw_notes out of application queries and model context. Use a separate runtime role with read access only to the catalog tables when wiring the application. The seeding role owns the tables and can read quarantined text.

## Phase 1 · Identity boundary

Signup and eval requests share one registration transaction. It creates the user, profile, empty cart and bearer digest together. Eval users have no email or password. Repeating an identical eval request creates a separate account. Signup stores a random salt and scrypt output using [OWASP scrypt parameters](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Login verifies the password and issues another independent token.

Clients receive 32 random bytes encoded as base64url. Only the SHA-256 digest is stored in bearer_tokens. Tokens remain valid until their row or user is deleted. Treat them as secrets. No public deployment, expiry, rate limiting or recovery flow is included in this phase.

The authenticated helper derives the user ID from the bearer digest. It sets twiggy.user_id for the current transaction only, preventing identity reuse when another request borrows that connection. Profile queries and the ownership service filter by that ID. PostgreSQL row-level policies independently restrict reads and writes for ordinary roles. Superusers and roles with BYPASSRLS bypass these policies.

The identity migration establishes ownership before commerce fields are added. Tests exercise an updated_at write to prove that knowing another user's record ID grants no access. The test suite also runs queries without ownership filters when row security is active.

## Phase 2 · Commerce and simulated time

The [Phase 2 walkthrough](docs/PHASE_2.md) traces search, menus, cart edits, checkout, tracking and cancellation. Every route uses the Phase 1 bearer transaction. Search combines dish-level constraints and computes travel from coordinates or a city reference point. Catalog queries select explicit columns and exclude raw_notes.

Cart writes serialize on the owner's cart row. Checkout also takes shared locks on the restaurant, dishes and profile while checking availability and pricing. It atomically saves an order snapshot and empties the cart. A transaction rollback preserves the cart. Order reads and cancellation lock the same owner-scoped order row. Each tick catches up from placed_at using the database clock, with 15 seconds per stage. Cancellation closes when preparation begins. Orders are simulated and no money changes hands.

## Checkout authorization

The [checkout guide](docs/PHASE_3.md) covers the request sequence and rejection cases. All commerce routes use the authenticated transaction. The shared safety policy checks catalog diet categories and allergen tags against the stored profile. Search can narrow those choices. Cart writes, preview, reconfirmation and placement recheck current data. Unknown allergen tags fail closed. The service omits descriptions and restricts display names to the reviewed v1 vocabulary.

A customer can change the cart between a preview and a later request. A language model cannot establish that the approved order still matches the current cart. The server issues a random confirmation_id with a five-minute lifetime. The row binds the authenticated user to a SHA-256 digest of the cart revision, sorted lines, computed totals, ETA and profile. Edits increment the revision even if a later edit restores the same contents.

For totals over ₹2,000 a separate request must explicitly confirm the exact amount before placement. The client is responsible for collecting that approval from the customer. The server checks the record again when consuming it. The guarded update, order insertion and cart clearing commit or roll back together. Concurrent requests serialize on the same cart. Expired and consumed records cannot authorize an order.

## MCP transport and user isolation

The [Streamable HTTP route](src/app/mcp/route.ts) creates a stateless SDK server for each authenticated POST. It returns JSON responses and accepts no persistent transport sessions. A client must send a bearer token even for initialization and discovery. Requests without an Origin header are supported for native clients. When present, Origin must match the request origin or the single trusted origin configured through MCP_ALLOWED_ORIGIN.

[Tool registration](src/mcp/server.ts) captures only the authorized transaction function for that request. It never accepts an owner ID from tool arguments. Each invocation sets the transaction-local PostgreSQL owner before calling the same service used by the REST routes. Domain exceptions roll back writes before the adapter converts them to tool errors. A malformed token is rejected at the HTTP layer.

The eight tools share the existing checkout protocol. For high-value orders, a second preview_order invocation records explicit approval of the original ID and total through the reconfirmation service. Only place_order can consume that ID. See the [Inspector walkthrough](docs/PHASE_4.md) for the wire-level example.

## Genie conversation and checkout

The [chat route](src/app/api/genie/route.ts) authenticates each turn, validates the message and streams newline-delimited JSON. The browser receives tool events during execution, then reply text and a final cart snapshot after commit. If a tool fails, the transaction rolls back. A trace records attempted calls, so the final snapshot determines the displayed cart.

[Search interpretation](src/genie/search.ts) extracts explicit constraints locally. When enabled, an optional chat completions endpoint receives selected unrecognized messages before the transaction starts. Its strict schema accepts only dish, cuisine, maximum price and maximum ETA. Invalid output or a timeout falls back to local matching. The model has no tool access.

The [agent](src/genie/agent.ts) locks the user's conversation row for each turn. It asks one question when the target is unclear, resolves references such as “first” against the last choices and uses the last edited dish for “make it two”. An in-process MCP client calls the same eight tools as the HTTP server under the authenticated transaction. Quantity changes and clearing use the shared cart service directly. The trace labels these as `cart.set` and `cart.clear`.

A preview stores the actual `confirmation_id` in server-side state. The browser gets a random reply identifier. An exact `yes` after trimming and case folding must match the current prompt through that identifier. A high total rotates the identifier and requests separate approval. Database checks enforce ownership, expiry, cart integrity and single use even if two replies arrive together. Keeping these checks in code prevents a generated reply from authorizing a purchase.

PostgreSQL stores search context, choices, dish focus and pending approval under row-level security. The message history stays in React state. A query ranks dishes by appearances in non-cancelled orders for this account, breaking ties by recency. Current profile and catalog checks still apply.

The browser opens an authenticated [Server-Sent Events stream](src/app/api/genie/[id]/events/route.ts) using fetch so the bearer token stays in the request header. The server reads the order every 1.5 seconds, releases the database connection between reads and pushes each changed stage. Delivery, cancellation or disconnection ends the stream.

## Evaluating a conversation

[The Python harness](py/evals.py) reads the checksum-verified catalog and sample intents through the seeder. It creates a separate identity through POST /api/eval/token for each case. It sends the original user text to POST /api/genie and uses the same bearer token at /mcp to inspect the cart and track any placed order. The evaluator selects the first eligible suggestion and supplies explicit approval only after checking the preview. It never reads confirmation IDs from the database.

The expected choices come from a separate Python filter over the normalized dataset. It checks availability, profile restrictions, the requested food, budget and applicable timing constraints. A missing match requires a search and a question with no cart change. This avoids rewarding an agent that refuses every request. The [evaluation guide](docs/PHASE_6.md) describes how additional fixtures exercise paths the original catalog cannot reach.

The first run exposed a budget error. “Maximum spend 300 rupees” left the search uncapped because the parser skipped the intervening noun. The [search parser](src/genie/search.ts) now recognizes spend, budget and price after max or maximum. Checking every displayed price caught the ₹343 suggestion even though the top result was within budget. The same case then passed with a highest price of ₹286.
