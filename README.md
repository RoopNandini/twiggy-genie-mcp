# Twiggy + Genie MCP Commerce

Start with the [Phase 0 walkthrough](docs/PHASE_0.md) for a file map, a worked example and verification steps.

Phase 0 provides a Next.js App Router skeleton and a Python loader for a local PostgreSQL catalog. The app does not serve catalog data yet.

## Local setup

Use Node.js 22+, npm, Python 3.10+, and a running PostgreSQL server with the createdb utility. The default URL assumes your OS account can connect to localhost and create tables. Skip createdb if the database exists. Adjust the ignored .env for local credentials if needed.

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r py/requirements.txt
cp -n .env.example .env
createdb -h localhost twiggy
python py/seed.py
python py/seed.py
npm run typecheck
npm run build
npm run dev
```

Open http://localhost:3000/genie or GET /api. POST /mcp intentionally returns 501.

## Check ingestion

The loader downloads [Twiggy v1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) into ignored data/, verifies SHA-256, and reads JSON in memory. Subsequent runs use the verified cache. If the cache is corrupt, move it aside and retry. Review any upstream change before updating the digest.

On a fresh database, both runs should report equal total and unique counts of 120 restaurants, 3000 dishes and 120 raw_notes. The second should show changed=0 throughout. The 40 intents remain in the archive. See [architecture](ARCHITECTURE.md) for data handling.

Keep credentials in .env or environment variables. Only .env.example belongs in Git. Ignore patterns cannot detect secrets embedded in code.
