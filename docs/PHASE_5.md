# Phase 5 · How Genie handles an order

Start with a single question. When you type `make it two`, how does Genie know which dish to change, and why does it ask for approval again?

## Run a conversation

Follow the [local setup](../README.md#local-setup) once. For an existing checkout with PostgreSQL running and the Python environment installed, run the following from the repository root.

```sh
npm ci
npm run db:migrate
.venv/bin/python py/seed.py
npm run dev
```

Open [Genie](http://localhost:3000/genie) in a fresh browser session. The page requests a guest token from the existing eval token endpoint and stores it in session storage. The example uses the default vegetarian profile in Bengaluru. Orders are simulated.

| Send one message at a time | What to look for |
| --- | --- |
| `something nice` | Genie asks one question. The cart stays empty. |
| `Show me dosa under ₹400` | Expand the tool trace to see the restaurant search. |
| `Add D0001` | The cart shows one Mysore Masala Dosa for ₹343. The trace includes `add_to_cart` and `preview_order`. |
| `make it two` | Genie uses the last edited dish, sets its quantity to two and previews ₹686. |
| `no` | The cart remains intact. Approval is cleared. |
| `review cart` | Check the items, total and estimated delivery time. |
| `yes` | The order is placed once. The cart clears and the tracker advances about every 15 seconds. |
| `show my usual` | The dosa appears as a suggestion. You still choose whether to order it. |

For the high-value case, start with an empty cart. Send `Add D0001`, then `make it six`. At ₹2,058 the first `yes` opens a second prompt. Only a separate `yes` to that prompt places the order. The profile budget guides recommendations. The ₹2,000 approval rule applies independently.

## Read the code in request order

| File | What to follow |
| --- | --- |
| [page.tsx](../src/app/genie/page.tsx) | Find `send`. It adds the message to the thread, collects trace events and replaces the cart with the server result. The cart buttons use the same conversation. |
| [client.ts](../src/app/genie/client.ts) and [types.ts](../src/genie/types.ts) | The browser attaches the bearer token and reads complete JSON lines from the response. The shared types describe each event. |
| [genie.css](../src/app/genie/genie.css) and [art.tsx](../src/app/genie/art.tsx) | Responsive layout, cart drawer and inline illustrations. The fonts and icons come from dependencies in package.json. |
| [Chat route](../src/app/api/genie/route.ts) | GET loads the account and cart. POST validates one turn and streams tool activity followed by the reply. |
| [search.ts](../src/genie/search.ts) and [labels.ts](../src/domain/commerce/labels.ts) | Look for the reviewed dish names, price and time parsing, follow-up filters and ranking. |
| [agent.ts](../src/genie/agent.ts) | Follow `turn` to `respond`, then `edit` and `review`. The edit uses the shared cart service. The preview uses the existing MCP server. |
| [004_genie.sql](../db/004_genie.sql) and [migrate.mjs](../scripts/migrate.mjs) | The migration creates one private context row per user. Row locking serializes simultaneous replies. The order history index supports lookup of recent orders. |
| [Order events](../src/app/api/genie/%5Bid%5D/events/route.ts) | A separate stream sends delivery stages to the tracker. Each read checks the order owner. |

## Why a new preview matters

After the first addition, the server remembers D0001 as the focus. Doubling the quantity changes the cart and invalidates its earlier checkout approval. Genie stores the next confirmation ID on the server and gives the browser a new prompt identifier. The browser sends that identifier with the next reply. Even if an old tab sends a delayed yes, the checkout service still requires a current, unused confirmation.

Reloading clears the visible conversation. The same token can recover the cart, latest order and favorite. Use `review cart` to request a fresh approval. A different guest account has its own history. Cancelled orders do not contribute to favorites.

## Optional search model

Local rules cover common dish names, filters and cart commands. For additional phrasing, set `GENIE_MODEL_URL` to a full chat completions endpoint, `GENIE_MODEL` to the model name and `GENIE_MODEL_KEY` if required in the ignored .env file. Restart Next.js. Enabling this sends selected free-form messages to that provider. Use a trusted endpoint and keep private information out of messages. The provider can suggest search filters only. The agent controls tool selection and checkout in TypeScript.

## Verify the behavior

In a second terminal, with the seeded local server running, run the following. The HTTP tests create guest accounts and simulated orders. The live tracking case waits for an actual stage change.

```sh
node --import tsx --test tests/genie.test.ts
npm run test:genie
```

Read the [parser tests](../tests/genie.test.ts) for filter refinement and mocked model replies. The [HTTP tests](../tests/genie.http.mjs) show the messages sent over the wire, including two concurrent replies to one approval prompt.

## Why ask for a fresh preview?

A menu can update a cart while the approval prompt is hidden. The page discards that hidden approval. A useful next step is to show the exact line that changed when someone returns to chat.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
