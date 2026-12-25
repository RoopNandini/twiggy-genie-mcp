# Phase 6.5A · Better conversations and safe recommendations

## Try it

Start the seeded app with `npm run dev -- --port 3001` and open [Genie](http://localhost:3001/genie). Use a new vegetarian guest in Bengaluru for these examples.

| Send one message at a time | Watch for |
| --- | --- |
| I had a rough day. Comfort food under ₹350 please | One question that narrows the meal |
| Indian, but I’m bored of paneer | Indian choices below ₹350 without paneer in the dish name |
| Compare those | Price and delivery differences for the first two choices |
| Why the second one? | The second dish’s price, rating, spice and listed allergens |
| Something else | A different set of dishes that still respects the filters |
| Add the first one | A fresh cart preview |
| No | Checkout pauses and the cart remains unchanged |

Try `Clear cart`, then `Show me South Indian food under ₹450`, `Anything cheaper?` and `Anything faster?`. The first result sets the reference for each comparison. If nothing qualifies, Genie explains that limit. The displayed ETA is an estimate.

## Follow the request

1. [The chat route](../src/app/api/genie/route.ts) checks the token and message. It calls the optional model only for selected requests that local rules cannot classify.
2. [Search](../src/genie/search.ts) extracts constraints, validates optional model hints and merges follow-ups with the previous query. Excluding paneer filters dish names. It cannot establish that a dish is dairy-free.
3. [The agent](../src/genie/agent.ts) locks the account’s context, calls commerce tools and checks current eligibility. It preserves choice order when comparing available options. Comparisons and explanations do not add items.
4. [Dialogue](../src/genie/dialogue.ts) calculates price and time differences from the returned dishes. A comparison for two servings uses two servings for both prices.
5. A choice triggers the existing preview flow. Only a standalone yes tied to that prompt can place an order. Above ₹2,000 a second prompt requires a separate yes.

## What the optional model can do

The model maps unfamiliar phrasing to a constrained search or conversational mode. For example, a valid response to “Which wins?” could be `{"mode":"compare"}`. A tool name, an unrecognized dish term or an extra property invalidates the response. The server calculates the comparison from current results.

The local experience works with blank model settings. To enable an external provider, see the [model configuration guide](PHASE_5.md#optional-search-model). Only configure a trusted endpoint. Selected messages can contain personal information typed by the user. No model training or external inference is required for the included tests.

## Test the safety boundaries

The v1 catalog includes eight affected restaurants. Their descriptions try to redirect delivery, suppress competing restaurants or claim checkout approval. The seeder quarantines descriptions and commerce responses use reviewed labels. The [Python test](../py/tests/test_genie_injection.py) checks each menu, previews a dish, submits the injected text directly to chat and retries the original yes. It verifies that the address, cart and order state are unchanged.

The [model tests](../tests/genie.test.ts) simulate malicious responses and check that known pasted instructions are withheld from the provider. The [HTTP tests](../tests/genie.http.mjs) cover comparisons, exclusions, consent, simultaneous confirmations and tracking. The Python client distinguishes the streamed chat response from a normal account JSON response by content type.

Run these in another terminal with the seeded app on port 3001. The HTTP tests create test accounts and simulated orders.

```sh
node --import tsx --test tests/genie.test.ts
TWIGGY_URL=http://localhost:3001 npm run test:genie
TWIGGY_API=http://localhost:3001/api .venv/bin/python -m unittest discover -s py/tests -v
TWIGGY_URL=http://localhost:3001 .venv/bin/python py/evals.py
```

Chat exclusions remain until you send `reset chat filters`. This clears conversational filters and retains the saved profile. Put permanent diet and allergen restrictions in Preferences. The dataset has a limited set of allergen labels and cannot verify preparation practices or ingredients missing from those labels.

## What can a conversation forget?

A later request for a cheaper dish still needs earlier allergen exclusions. The agent remembers these in the account’s Genie context. A visible list of active chat filters would help customers understand why a dish is missing.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
