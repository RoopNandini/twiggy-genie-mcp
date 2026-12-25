# Start here · Follow one dosa order through Twiggy

**First question to answer** — When I change one dosa to two, where does ₹686 come from?

The browser shows the number. The server looks up the price, multiplies it by the quantity and returns the updated cart. PostgreSQL remembers what is in the cart. You can follow that entire trip with just three files open.

| If you have… | Try this |
| --- | --- |
| 5 minutes | [Find the file behind a button](#find-the-code) |
| 15 minutes | [Follow one order](#follow-one-order) with the browser and editor side by side |
| 30 minutes | [Inspect the request](#see-it-in-the-browser), predict each response and try a failure |
| More time | [Read the longer walkthrough](CODE_WALKTHROUGH.md) for SQL, tokens, Python and TypeScript syntax |

## Find the code

Open the repository folder containing `package.json` in VS Code. On Mac, press **Cmd+P** to open a path, **Cmd+F** to find a word in that file and **Cmd+Shift+F** to search the project. On Windows or Linux, use Ctrl in place of Cmd. Press **F12** on a function name to open its definition. **Shift+F12** finds callers.

Try this now. Search for the visible words `Review order`. In [page.tsx](../src/app/genie/page.tsx), find the button that calls `send("Review cart")`. Search the same file for `async function send`. Inside it, follow `chat` to [client.ts](../src/app/genie/client.ts). The call to `api("genie", …)` tells you which URL to look for.

| I want to understand… | First file to open | Search inside it for… |
| --- | --- | --- |
| Why the home page opens Genie | [app/page.tsx](../src/app/page.tsx) | `redirect` |
| What the cart button opens | [genie/page.tsx](../src/app/genie/page.tsx) | `setMobileCart` |
| Why a dish disappeared after filtering | [explore.tsx](../src/app/genie/explore.tsx) | `const matches`, then [the catalog route](../src/app/api/genie/catalog/route.ts) if it never arrived |
| Which photo, price and time appear together | [covers.ts](../src/app/genie/covers.ts) | `featureRestaurants` |
| How a guest gets a profile | [client.ts](../src/app/genie/client.ts) | `guest` → [eval token](../src/app/api/eval/token/route.ts) → [register](../src/domain/auth.ts) |
| Where “under ₹400” becomes a number | [search.ts](../src/genie/search.ts) | `parseSearch`, then `max_price` |
| How Genie knows what “it” means | [agent.ts](../src/genie/agent.ts) | `state.focus` and `state.choices` |
| What prevents an unsafe order | [safety.ts](../src/domain/commerce/safety.ts) | `blocked`, then `requireSafe` in [cart.ts](../src/domain/commerce/cart.ts) |
| Why an old approval fails | [cart.ts](../src/domain/commerce/cart.ts) | `snapshot`, `checkout`, `used_at` |
| Why delivery status changes | [orders.ts](../src/domain/commerce/orders.ts) | `tick`, then [the events route](../src/app/api/genie/%5Bid%5D/events/route.ts) |
| Where the menu data comes from | [seed.py](../py/seed.py) | Start at `__main__` and follow `dataset`, `normalize` and `seed` |
| How the benchmark judges success | [evals.py](../py/evals.py) | `run_case`, `candidates`, `checkout` and `summarize` |

**Read paths like addresses.** In this project, an import starting with `@/` starts at `src/`. A Next.js `page.tsx` renders a screen. A `route.ts` handles requests. For example, `POST /api/genie` goes to the exported `POST` function in [src/app/api/genie/route.ts](../src/app/api/genie/route.ts). In a path like `orders/[id]`, the brackets stand for a real order ID.

## Follow one order

Use [local setup](../README.md#local-setup) once. With the seeded database running, start `npm run dev` and open the printed URL. Use a fresh browser session with the default vegetarian Bengaluru profile and an empty cart. Choose **Ask Genie**. All orders are simulated.

Keep [the screen](../src/app/genie/page.tsx), [the conversation logic](../src/genie/agent.ts) and [the cart service](../src/domain/commerce/cart.ts) open. At each step ask yourself what changed on screen, what changed in the database and whether an order exists.

| Step | What to do | What happens inside Twiggy |
| --- | --- | --- |
| 1 | Open Explore | The browser reuses a session token or requests a guest account. A token identifies the session. A new guest gets a profile and an empty cart. |
| 2 | Ask Genie `Show me dosa under ₹400` | `parseSearch` converts “under” to ₹399 because prices are whole rupees. `search_restaurants` retrieves eligible dishes. `rank` chooses suggestions. No item has been added. |
| 3 | Send `Add D0001` | The agent calls `add_to_cart` and `preview_order`. Dish D0001 is Mysore Masala Dosa at Chaat Hub 1. The database stores one serving and a temporary approval record. The preview shows ₹343. |
| 4 | Send `make it two` | Genie remembers D0001 as the last edited dish. `changeCart` sets its quantity to 2. `readCart` calculates ₹343 × 2 = ₹686. A fresh preview replaces the old approval prompt. |
| 5 | Send `no` | The cart keeps both servings. The pending chat approval is cleared. No order exists. This is a good place to stop and inspect the data. |
| 6 | Send `review cart`, then `yes` | Genie checks which prompt you answered. The server checks the current cart, consumes the confirmation once, saves an order and clears the cart in one database transaction. If a write fails, the transaction rolls back. |
| 7 | Open Orders | You see the purchased items. The tracker receives changes through an open connection called Server-Sent Events. The server calculates the stage from elapsed time. |

**Why did ₹686 work with a ₹500 budget?** The saved budget helps rank suggestions and displays a warning. A number in a search request limits those search results. Neither sets a permanent spending cap. A separate checkout rule requires a second approval above ₹2,000. Six of these dosas cost ₹2,058. Try `make it six` at step 4 and decline to see the difference.

### What connects the three files?

```text
Browser                   Next.js server                     PostgreSQL
page.tsx → client.ts  →   POST /api/genie
                           ├─ auth.ts finds the owner     →   bearer_tokens
                           └─ agent.ts reads the turn     ↔   genie_state
                               ├─ search.ts parses words
                               └─ MCP tools or cart edits
                                   ├─ catalog.ts          ←   restaurants, dishes, profiles
                                   └─ cart.ts             ↔   cart_items, order_confirmations, orders
screen updates        ←   tool events, reply and current cart
```

MCP stands for **Model Context Protocol**. A tool is a named action with checked inputs. The [tool registry](../src/mcp/server.ts) connects names like `add_to_cart` to TypeScript functions. Genie calls these tools inside the server. A separate MCP client reaches the same registry over [POST /mcp](../src/app/mcp/route.ts). Quantity edits also call the cart service directly. That is why a chat can show a tool trace without the browser sending a request to `/mcp`.

**Where is the AI?** [The agent](../src/genie/agent.ts) can run the ordering flow locally. An optional model helps classify selected search requests. The server decides which actions are allowed. A restaurant description, a speech transcript or a model suggestion cannot supply checkout authorization.

## See it in the browser

1. Open Developer Tools, select **Network**, choose **Fetch/XHR** and reload. In Chrome on Mac use **Cmd+Option+I**. Search the request list for `genie`.
2. In Explore, type `dosa`. The browser filters the catalog it already received from `GET /api/genie/catalog`. Seeing no new network request while typing is expected.
3. Send the same word in Ask Genie. Open the new `POST /api/genie` request and inspect **Payload**. Look for `message`. In **Response**, look for `tool`, `text` and `done`. These are separate JSON lines. [types.ts](../src/genie/types.ts) describes the fields each event carries.
4. After `make it two`, find `reply.cart.items` in the final event. Predict the following values before expanding the response.

```json
{"dish_id":"D0001","price":343,"quantity":2,"subtotal":686}
```

This is a shortened item. If the subtotal is right here but wrong on screen, inspect the React rendering. If it is wrong in the response, inspect `readCart` and the stored dish price. Keep bearer tokens, invite links, personal addresses and approval values out of screenshots.

### Three values that are easy to confuse

| Value | What question does it answer? | Where to find it |
| --- | --- | --- |
| Bearer token | Whose account is this? | The browser sends it in a request header. [Authentication](../src/domain/auth.ts) looks up its digest. |
| `approval` / `reply_to` | Which chat prompt did this “yes” answer? | The [page](../src/app/genie/page.tsx) sends the prompt identifier back to the agent. |
| `confirmation_id` | Can this user place this exact order now? | [The confirmation table](../db/003_confirmations.sql) records the owner, cart fingerprint, expiry and use. Genie keeps the ID on the server. A direct MCP client receives it from `preview_order`. |

## Where to go next

- **Trace the data.** [Import a dish](PHASE_0.md) → [identify the customer](PHASE_1.md) → [calculate the ETA](PHASE_2.md#how-the-delivery-estimate-works) → [check approval](PHASE_3.md).
- **Trace the assistant.** [Inspect the eight tools](PHASE_4.md) → [follow a chat](PHASE_5.md) → [understand the 45 benchmark cases](PHASE_6.md) → [test suspicious instructions](PHASE_6_5A.md).
- **Trace the browser.** [Explore and the cart](PHASE_6_5B.md) → [failed requests and recovery](PHASE_6_5C.md) → [Hinglish, voice, groups and suggestions](PHASE_7.md).
- **Prepare for a walkthrough.** Read [what went wrong and what to improve](LESSONS.md). Pick one example and explain the symptom, the evidence, the fix and the remaining limitation without looking at the code.
