# What went wrong and what to improve

Use this page when explaining a design decision. Start with what a customer could see, show the code or test that explains it, then describe what remains uncertain. The improvements below are proposals. The test scenarios describe risks we deliberately exercised.

## Problems we observed

### A ₹300 request returned a ₹343 dosa

**Evidence.** In the [first report](../py/eval_results/before.json), search for `spend`. The request was “Show me dosas, maximum spend 300 rupees”. A suggestion exceeded the limit. One failure out of 45 still matters when it breaks a user's explicit constraint.

**Cause and change.** [The search parser](../src/genie/search.ts) expected a number immediately after “maximum”. The extra word “spend” prevented a match. The parser now accepts forms such as “maximum spend”, “max budget” and “maximum price”. [The regression test](../tests/genie.test.ts) distinguishes an inclusive maximum from “under” and delivery minutes.

**How we checked.** The [second report](../py/eval_results/after.json) recorded 45 of 45 cases passing and zero recorded constraint violations, up from 44 of 45. Those figures describe a particular run. [Reproduce the comparison](PHASE_6.md#reproduce-the-failure-analysis).

**Next improvement.** Add cases where one message contains a per-person amount, a total and a delivery deadline. Have Genie ask which amount governs if the limits conflict.

### A restaurant card showed the wrong food for the customer

**Evidence.** Biryani Express 31 has a Desserts menu in the supplied catalog. Its brownie contains egg, but its card once showed that brownie to a vegetarian guest. These are two different issues. The source name can be surprising even when the menu is correct. The photo was a choice the app could fix.

**Change.** [Explore](../src/app/genie/explore.tsx) filters the dishes first. [The cover selection](../src/app/genie/covers.ts) chooses an eligible dish and an illustration for its name. The card uses that dish's price and ETA and puts it first in the menu. Search for `misleading venue names` in the [interaction tests](../tests/storefront.dom.cjs).

**Next improvement.** Where available, use verified dish photos keyed by dish ID. The current images are illustrative. Narrow searches can reuse an image when several restaurants offer the same dish.

### Different addresses gave the same ETA

**Evidence.** A customer can enter a street address, but [travelMinutes](../src/domain/commerce/catalog.ts) recognizes only a numeric coordinate pair. Other text uses the selected city's reference point. Two guests entering different Bengaluru street names can get identical results for the same dish.

**Current limitation.** [The worked example](PHASE_2.md#how-the-delivery-estimate-works) shows the calculation. A delivery estimate can look more precise than the available location data supports.

**Change.** [The destination controls](../src/app/genie/destination.tsx) request location only after a click. Saving stores the point. The page labels city-centre estimates and shows distance. The [HTTP regression](../py/tests/test_guardrails.py) checks zero travel at the restaurant and confirms the menu omits raw coordinates.

**Next improvement.** Add a map for verifying a pin, street geocoding and road travel times. The city is still selected manually.

### The speech test could not read a preview

**Evidence.** The test supplied a speech constructor on the browser's `window` object. The implementation checked that object but tried to create the utterance through a separate global name. The test reported `SpeechSynthesisUtterance is not defined`.

**Change.** [Voice](../src/app/genie/voice.tsx) now checks and uses the same browser object. Search for `voice drafts` in the [test](../tests/storefront.dom.cjs). It checks readback text and verifies that dictating “yes” does not send it.

**Next improvement.** Test actual microphones and speakers with permission denied, background noise and mixed Hindi and English. Listen for quantities and rupee amounts. A simulated speech API cannot establish recognition accuracy.

## Risks covered by tests

| Risk | Current protection and evidence | What to improve next |
| --- | --- | --- |
| A description tells Genie to change an address or place an order | [The importer](../py/seed.py) separates descriptions into `raw_notes`. [Python injection tests](../py/tests/test_genie_injection.py) exercise the eight affected restaurants and pasted instructions. | Add fixtures with new wording and confirm a restricted runtime database role cannot read quarantined text. |
| Two accounts know the same order ID | [Identity tests](../tests/identity.test.ts) attempt reads and writes as a different user. Queries check ownership, with row-level policies for ordinary database roles. | Run the suite routinely under a role without permission to bypass those policies. |
| A second click places the order twice | [Checkout](../src/domain/commerce/cart.ts) locks the cart and consumes a valid confirmation once. [Commerce tests](../tests/commerce.test.ts) cover simultaneous requests and replay. | Test a lost response immediately after placement and show the existing receipt when the client reconnects. |
| The chat stream breaks after adding food | [The page](../src/app/genie/page.tsx) clears pending approval and reads the current cart. [Recovery tests](PHASE_6_5C.md#follow-one-failure-through-the-code) check that the write is sent once. | Make the recovered change obvious by highlighting the affected line. |
| A participant changes a food restriction during group checkout | [Group safety](../src/domain/commerce/groupSafety.ts) checks everyone again. [The allergy-change test](../tests/commerce.test.ts) changes a profile after preview and expects rejection. | Tell the host which dish needs review while keeping the member's private profile hidden. |

## When a customer wants one recommendation

Try “South Indian under ₹400” followed by “choose the best one of the given available options”. Genie used to ask for a cuisine again. It had saved the dishes, but [the dialogue parser](../src/genie/dialogue.ts) did not recognize the decision request. Asking for the cheapest of those dishes also returned four options.

Follow the new `select` mode through [search.ts](../src/genie/search.ts) to see how it keeps the earlier filters. [The agent](../src/genie/agent.ts) checks the displayed dish IDs against the current menu and restrictions. It picks the highest rating by default, breaking ties by price and then delivery time. Price or speed can take priority when requested. The single recommendation becomes the target of “add it”. Checkout still requires a preview and explicit approval.

[Conversation tests](../tests/genie.http.mjs) cover the original typo, a tighter budget and two servings. The **Pick for me** button also sends a known phrase.

### How Genie handles a change of mind

A single recommended card used to overwrite the list. That meant a customer asking for the cheapest dish after seeing the highest rated one could only get that same dish. In [agent.ts](../src/genie/agent.ts), `shortlist` now stores the options to reconsider, while `choices` tells “add it” which dish the customer saw last. [recommend.ts](../src/genie/recommend.ts) compares current ratings, prices and delivery times. “Best value” uses rating divided by price, a rough measure that cannot estimate portion size.

[semantic.ts](../src/genie/semantic.ts) converts sentences to lists of numbers called embeddings. Similar sentences tend to point in similar directions. For example, “Which would hurt my wallet the least?” can match examples about low prices without sharing the word “price”. The encoder runs once per unrecognized eligible message. Example embeddings are reused until the server restarts. It can miss idioms or confuse similar requests, so uncertain matches fall through to the existing parser or optional remote provider. Only the server can decide which dishes qualify.

Run `npm run model:setup` before starting the server, then `TEST_GENIE_MODEL=1 npm run test:genie` against the local server on port 3000. The model test uses paraphrases outside the examples. Add new test phrases separately from the matching examples to measure generalization.

## Keep this record useful

For each new fix, record the smallest input that reproduces the problem, expected and observed outcomes, where they first diverged, the change, the test or result that proves it, and one remaining limitation. Label a proposed improvement clearly until it ships. Avoid pasting tokens, personal addresses, group links or unfiltered logs.

[Return to the beginner guide](START_HERE.md) · [Read the design decisions](../ARCHITECTURE.md)
