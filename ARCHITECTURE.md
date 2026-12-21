# Phase 0 architecture

The TypeScript app reserves src/app/api for HTTP routes, src/app/mcp for the protocol endpoint, src/app/genie for the UI and src/domain for shared services. The Python process owns catalog ingestion. It uses DATABASE_URL from the environment or root .env. PG_SOCKET optionally supplies a local Unix socket path.

## Catalog integrity

The loader verifies the archive digest before extracting three named JSON entries in memory. It checks cardinality, unique source IDs, restaurant references and 25 dishes per restaurant. PostgreSQL enforces numeric ranges, required fields, primary keys and the menu foreign key. A single transaction applies the schema and upserts changed records by original ID. Failures roll back the import. Unrelated rows are never deleted.

City and cuisine use title case. is_closed inverts the source is_open flag. Prices are integer rupees and prep times are minutes. The source contains spice level zero, so the accepted range is 0–5. Jain-friendly vegetarian dishes use the more specific jain label and remain vegetarian. Egg dishes use eggetarian. Allergen tags are validated, deduplicated and sorted.

## Untrusted text

All source descriptions go to raw_notes keyed by the globally distinct R and D identifiers. Neither catalog table has a description column. This avoids relying on a blacklist of known attacks. Keep raw_notes out of application queries and model context. Use a separate runtime role with read access only to the catalog tables when wiring the application. The seeding role owns the tables and can read quarantined text.
