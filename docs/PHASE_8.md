# Phase 8 · Deploy and verify Twiggy

The repository contains one Next.js server and one PostgreSQL database. Python imports the menu before the web server starts. The browser, REST routes and MCP clients all use the same server URL. Use a dedicated demonstration database and fictional customer details. Orders are simulated.

## Check the local release

Follow [local setup](../README.md#local-setup). Stop the development server before building in the same directory.

```sh
npm run model:setup
npm run typecheck
npm run build
npm start
```

The Docker build downloads the model and tokenizer from a pinned revision and checks their SHA-256 digests. It also downloads the catalog. The running container reads these files locally. A build needs outbound access to the package registries, Hugging Face and the dataset host. The local encoder needs no API key.

In a second terminal run `TWIGGY_URL=http://localhost:3000 npm run smoke`. This creates a guest, checks all eight tool names and reads a menu. It does not place an order or print a token.

| File | Role | How to diagnose a failure |
| --- | --- | --- |
| [Dockerfile](../Dockerfile) | Builds Next.js and downloads the checksum-verified catalog into the image. The runtime starts as the node user. | A checksum error means the downloaded archive differs from the version pinned in the importer. Verify the source before changing the pin. |
| [.dockerignore](../.dockerignore) | Limits the build inputs so local secrets, database dumps and cached archives stay outside the build context. | Check the allowlist if a required file is missing. |
| [render.yaml](../render.yaml) | Defines a web service and a database in the same region. The provider injects the private connection string. | Confirm the selected plan is available and review the estimated cost before provisioning. |
| [migrate.mjs](../scripts/migrate.mjs) and [seed.py](../py/seed.py) | Create the tables and import the catalog at startup. Both must succeed before Next.js listens. | Check the service logs for the first failing command. Use a PostgreSQL URL without query parameters for this importer. |
| [Model setup](../scripts/setup-model.mjs) | Verifies MiniLM weights and tokenizer files before packaging them. | If validation fails, inspect the download and pinned source. Run `TEST_GENIE_MODEL=1 npm run test:genie` locally to check that inference works. |
| [Health route](../src/app/api/health/route.ts) | Returns 200 once catalog counts and required tables are present, otherwise 503. | A successful metadata response at /api alone does not establish database readiness. |
| [Smoke check](../scripts/smoke.mjs) | Requests the web page, rejects anonymous MCP access, issues a token and calls the tools through the SDK. | Use the service origin without a path. A 401 from anonymous MCP is expected. |

## Publish a demo

1. Push the release to the [public repository](https://github.com/RoopNandini/twiggy-genie-mcp) and check that `render.yaml` is visible on `main`.
2. In [Render](https://dashboard.render.com/), create a Blueprint from the repository. Select the branch containing the release. Review the web service and database before applying the plan. See the [Blueprint reference](https://render.com/docs/blueprint-spec).
3. The blueprint requests free plans. Check [Render’s limits](https://render.com/docs/free) before relying on them. Free databases expire after 30 days and idle web services can take time to wake up. Use a durable database with backups if the demo must remain available longer.
4. Wait for the service to become healthy. Copy its assigned HTTPS origin. The server uses the platform's PORT variable. Leave remote model credentials blank to use the bundled local encoder and rules. For a browser MCP client on another origin, set MCP_ALLOWED_ORIGIN to its exact trusted origin.
5. Verify the assigned origin from the repository root. Replace the example domain with the real one.

```sh
export TWIGGY_URL=https://your-service.example
npm run smoke
```

Open `/genie` on the verified origin. Search for dosa, inspect an eligible menu, add a dish and decline the preview. Confirm the cart is unchanged. To test shared ordering, open a new group invite in a private window. Check speech and location permissions on an actual device.

## Release checklist

- Compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/main`. The hashes must match. Check the deployed revision separately in the hosting dashboard.
- Run [the test suites](../README.md#verification) and [the benchmark](PHASE_6.md) on a local seeded server. Only the smoke check is intended for a hosted instance.
- Keep secrets in the hosting environment. Leave customer data, bearer tokens, exact location screenshots and raw archives out of Git.
- The public eval route creates accounts. For longer operation, configure request limits, account cleanup, credential expiry and a least-privilege runtime role. Migrations and seeding currently run on every start using the application connection. Separate them into a single release job before scaling to multiple instances.
- If deployment fails, keep the last verified service running. Check schema compatibility and backup availability before rolling back database changes. Do not rerun destructive setup commands on an existing database.

## What can a green build miss?

A build can succeed with no database attached. A static host could show a page and still fail every API call. Verify the deployed URL with the SDK and a fresh identity before advertising a live endpoint. The next improvement is to run that check automatically after each deployment.
