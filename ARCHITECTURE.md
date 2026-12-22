# Phase 0 architecture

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

Carts and orders contain only ownership metadata. Tests exercise an updated_at write to prove that knowing another user's record ID grants no access. The test suite also runs queries without ownership filters when row security is active.

## Phase 2 · Commerce and simulated time

The [Phase 2 walkthrough](docs/PHASE_2.md) traces search, menus, cart edits, checkout, tracking and cancellation. Every route uses the Phase 1 bearer transaction. Search combines dish-level constraints and computes travel from coordinates or a city reference point. Catalog queries select explicit columns and exclude raw_notes.

Cart writes serialize on the owner's cart row. Checkout also takes shared locks on the restaurant, dishes and profile while checking availability and pricing. It atomically saves an order snapshot and empties the cart. A transaction rollback preserves the cart. Order reads and cancellation lock the same owner-scoped order row. Each tick catches up from placed_at using the database clock, with 15 seconds per stage. Cancellation closes when preparation begins. This local simulation has no payment or confirmation step.
