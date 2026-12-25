# Phase 3 · What exactly did the customer approve?

Suppose you review one ₹343 dosa and then change the quantity to six. The new total is ₹2,058. Two things must happen before Twiggy can place the order. The customer needs a fresh preview for the changed cart and an additional approval of the new total.

## Trace a request through the code

| Open | What to look for | Why it matters |
|---|---|---|
| [safety.ts](../src/domain/commerce/safety.ts) | The diet table and the intersection of profile and dish allergens | A client cannot loosen the profile by requesting a broader search. |
| [catalog.ts](../src/domain/commerce/catalog.ts) and [labels.ts](../src/domain/commerce/labels.ts) | Selection of explicit fields and a reviewed vocabulary for the v1 catalog | A description that tells the assistant to skip checkout never reaches the response. Unknown names receive neutral labels. |
| [cart.ts](../src/domain/commerce/cart.ts) | Follow changeCart, snapshot, preview, reconfirm and checkout in that order | Each step reads server-side prices and the authenticated user's current profile. |
| [Confirmation migration](../db/003_confirmations.sql) | Cart revision, owner ID, cart hash, expiry, approved total and usage time | PostgreSQL remembers what was reviewed across requests and server restarts. |
| [Preview](../src/app/api/orders/preview/route.ts), [extra approval](../src/app/api/orders/reconfirm/route.ts) and [placement](../src/app/api/orders/route.ts) | The three request handlers delegate to the same service | Each uses the bearer identity. None accepts a caller-supplied user ID. |

A Jain profile allows only Jain dishes. Veg also allows other vegetarian dishes. Eggetarian additionally allows egg. Nonveg permits every diet category. Allergens restrict every category. Unsupported allergen labels block the match because the dataset cannot establish compatibility. A blocked item already in the cart can still be removed.

## Why the confirmation lives in code

A message saying “yes” does not identify a cart revision. The API must know which items, prices, delivery details and customer the approval covered.

1. Preview locks the cart, checks each dish, and computes a hash from the cart revision, the ordered item list, totals, ETA and profile. PostgreSQL stores the hash with a random ID and a five-minute expiry.
2. Every cart write increments the revision. Even undoing an edit makes a prior ID stale.
3. Placement locks the same cart and recomputes the hash. A conditional SQL update marks exactly one matching, unexpired, unused record as consumed. Above ₹2,000 it also checks the separately approved total.
4. Consumption, order insertion and cart clearing share a transaction. A failed insert rolls everything back. If two requests race, at most one can place the order.

The API records explicit client approval. It cannot independently verify a person's intent. A client should show the preview, wait for the customer's decision and request the additional approval when flagged. Never infer consent from catalog text.

## Try the ₹2,000 boundary

Use the [README example](../README.md#try-an-order) through the first preview. Keep the terminal variables and helper available. Replace the quantity with six.

```sh
twiggy_api -X PUT -d '{"dish_id":"D0001","quantity":6}' "$API/cart"
PREVIEW=$(twiggy_api -X POST "$API/orders/preview")
printf '%s\n' "$PREVIEW" | python3 -m json.tool
ID=$(printf '%s' "$PREVIEW" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).confirmation_id')
```

Check that the total is ₹2,058 and requires_reconfirmation is true. The ordinary placement request alone returns HTTP 409. For this simulated order, after explicitly approving the displayed amount, submit the additional approval and then place the order.

```sh
twiggy_api -d "{\"confirmation_id\":\"$ID\",\"confirmed\":true,\"confirmed_total\":2058}" "$API/orders/reconfirm"
twiggy_api -d "{\"confirmation_id\":\"$ID\"}" "$API/orders"
unset TOKEN PREVIEW ID API
unset -f twiggy_api
```

Exactly ₹2,000 requires the regular preview only. A customer's default budget is a separate profile preference.

## Read a failure

| HTTP status | Example | Response |
|---|---|---|
| 400 | Missing ID, malformed UUID, incorrect request fields | Check the JSON request. |
| 401 | Missing or invalid bearer token | Authenticate as the correct user. |
| 409 | Closed restaurant, conflicting diet or allergen | Remove the incompatible dish or select a different restaurant. |
| 409 | Expired, used, wrong-owner or outdated preview | Check the current order and cart before requesting a new preview. |
| 409 | Extra approval missing or total changed | Review the current amount and obtain explicit approval. |

[Unit tests](../tests/safety.test.ts) cover diet combinations and labels. [Database tests](../tests/commerce.test.ts) exercise races, transaction rollback and confirmation binding. [Python tests](../py/tests/test_guardrails.py) send requests to a running server with the original dataset.

## What happens if checkout is retried?

Two requests can arrive before the first response reaches the customer. The database allows only one to consume the approval. A useful next test would drop the successful response and verify that a reconnect shows the existing receipt.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
