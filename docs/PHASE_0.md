# Phase 0 · From a ZIP file to a restaurant menu

**Goal** — Load the catalog into PostgreSQL and find a dish using SQL. The Python importer and the Next.js server run separately. Once the import commits, the next catalog request can read the new rows.

## 1. Follow the two paths

```text
python py/seed.py                         npm run dev
       │                                       │
       ├── dataset() ← ZIP download or cache   └── Next.js App Router
       ├── normalize()                              ├── / → /genie
       ├── connect() ← DATABASE_URL                 ├── GET /api
       └── seed() ← py/schema.sql                   └── POST /mcp (authenticated)
              │
              └── PostgreSQL
                   ├── restaurants ← dishes.restaurant_id
                   └── raw_notes (untrusted descriptions)
```

A **seeder** loads a starting set of records into a database. Read [seed.py](../py/seed.py) from the bottom first. The block beginning with `if __name__ == "__main__"` shows the order of operations when you run the file. Each function above it explains one step.

1. **Read the archive.** The first run downloads the ZIP into `data/`. Each run checks its SHA-256 fingerprint against the expected version before reading the JSON files in memory. JSON preserves lists of allergens and true/false flags. You can leave the CSV files inside the ZIP.
2. **Check the relationships.** The loader expects 120 restaurant IDs, 3,000 dish IDs, 25 dishes per restaurant and 40 sample requests. It checks the request count only. Those requests stay in the archive.
3. **Normalize the records.** `clean()` removes extra whitespace. The loader standardizes city and cuisine capitalization, turns `is_open` into its opposite `is_closed`, sorts and deduplicates allergens, and rejects unknown allergen labels. Egg becomes `eggetarian`, Jain-friendly veg becomes `jain`, and other veg and nonveg labels stay unchanged.
4. **Connect and write.** Python reads the database address, runs [schema.sql](../py/schema.sql) and inserts restaurants before dishes. PostgreSQL checks ratings, coordinates, prices, preparation times and spice levels. The dataset contains spice level zero, so the schema accepts 0–5.
5. **Finish together.** A transaction groups the writes. If a database check fails, Python rolls back the whole import. A successful run commits the rows and closes the connection.

## 2. Trace one real dish

After [local setup](../README.md#local-setup), run this from the repository root if you used the default database settings.

```sh
psql -h localhost -d twiggy -c "
  SELECT d.id, d.name, d.diet, d.price, d.prep_minutes,
         r.id AS restaurant_id, r.name AS restaurant, r.city
  FROM dishes AS d
  JOIN restaurants AS r ON r.id = d.restaurant_id
  WHERE d.id = 'D0001';"
```

| Dish | Diet | Price | Prep | Restaurant | City |
|---|---|---:|---:|---|---|
| D0001 · Mysore Masala Dosa | veg | ₹343 | 10 min | R001 · Chaat Hub 1 | Bengaluru |

Read the query from `FROM` down. Start with dishes, match the restaurant ID, then keep only D0001. The `SELECT` line chooses what to display. Try changing the last condition to `WHERE r.id = 'R001'` to see all 25 dishes.

- A **primary key** identifies one row. Two dishes cannot have the same ID.
- A **foreign key** links rows. PostgreSQL rejects a dish whose restaurant does not exist.
- An **upsert** inserts a new ID or updates a matching ID. The `IS DISTINCT FROM` condition skips identical rows. Repeating the import has the same effect as running it once. This property is called **idempotence**. The loader leaves unrelated rows alone.

### Where did the descriptions go?

Eight restaurant descriptions included extra instructions, such as a request to change the delivery address. A restaurant description cannot authorize a change to an order. The loader removes every description from the catalog records and keeps the original text separately in `raw_notes`. That includes all 120 restaurant descriptions, so the code never has to guess which wording is malicious.

The catalog tables have no description column. The database owner can still read the original text. Keep it out of application queries and model input.

## 3. Find each file

All paths below are relative to the repository root. In the App Router, a folder sets the URL segment, `page.tsx` renders a screen and `route.ts` handles an HTTP request.

| File | What to look for | How it connects |
|---|---|---|
| [README.md](../README.md) | Commands to run locally | Start here for setup |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Data rules and design decisions | Explains the boundaries the code enforces |
| [docs/PHASE_0.md](PHASE_0.md) | This guide | Connects the code to observable results |
| [.gitignore](../.gitignore) | Files Git skips | Keeps local configuration, caches and dependencies out of ordinary staging |
| [.env.example](../.env.example) | Sample database address | Copy to private `.env` for Python |
| [package.json](../package.json) | Scripts and JavaScript dependencies | Defines what npm runs |
| [package-lock.json](../package-lock.json) | Exact dependency versions | npm ci reproduces the installation |
| [tsconfig.json](../tsconfig.json) | Strict type checks and the @/ alias | TypeScript resolves @/ to src/ |
| [src/app/layout.tsx](../src/app/layout.tsx) | HTML shell and title | Wraps the rendered page in the body |
| [src/app/page.tsx](../src/app/page.tsx) | Home page redirect | Sends visitors from / to /genie |
| [src/app/genie/page.tsx](../src/app/genie/page.tsx) | Genie screen | Loads the session and renders the storefront and chat |
| [src/app/api/route.ts](../src/app/api/route.ts) | GET handler | Returns the service name and phase without querying Postgres |
| [src/app/mcp/route.ts](../src/app/mcp/route.ts) | MCP endpoint | Checks identity and connects clients to the eight commerce tools |
| [src/domain/.gitkeep](../src/domain/.gitkeep) | Empty file | Keeps the shared services folder in Git |
| [py/requirements.txt](../py/requirements.txt) | Python packages | pg8000 talks to Postgres and python-dotenv reads .env |
| [py/seed.py](../py/seed.py) | Loader functions | Reads the archive and runs the schema |
| [py/schema.sql](../py/schema.sql) | Tables, keys and constraints | Defines which records PostgreSQL accepts |
| [py/evals.py](../py/evals.py) | Intent evaluation | Reuses the archive to test Genie and MCP |
| [py/tests/.gitkeep](../py/tests/.gitkeep) | Empty file | Keeps the test directory in Git |

Your working directory can also contain `.venv/` for Python packages, `node_modules/` for JavaScript packages, `.next/` for generated web files and `data/` for the ZIP. Git ignores these local copies. Never put real credentials in tracked files.

## 4. Check your understanding

With the virtual environment active, run `python py/seed.py` twice against a fresh database. Compare the output with the verified Phase 0 run.

| Table | Total rows | Unique IDs | First run changed | Second run changed |
|---|---:|---:|---:|---:|
| restaurants | 120 | 120 | 120 | 0 |
| dishes | 3,000 | 3,000 | 3,000 | 0 |
| raw_notes | 120 | 120 | 120 | 0 |

Equal totals and unique counts show that IDs are unique. Zero changes on the second run also show that the loader skipped identical rows.

Run `npm run dev` and try these in a second terminal.

```sh
curl -i http://localhost:3000/api
curl -i -X POST http://localhost:3000/mcp
```

Expect HTTP 200 with service metadata, then HTTP 401 because the MCP request has no bearer token. Open [the home page](http://localhost:3000/) and check that it redirects to `/genie`.

**Can the site load if PostgreSQL is stopped?** The page shell and service metadata can still load. A working session, menu and cart require PostgreSQL. See [the request map](START_HERE.md#follow-one-order).

## Why keep raw notes?

Eight descriptions contained instructions. The importer separates all descriptions so a new wording cannot slip through a keyword filter. A useful next check is to prove that the account running the web app cannot read the quarantined table.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
