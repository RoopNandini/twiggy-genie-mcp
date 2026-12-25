# Phase 7 · Ordering with Genie

Run `npm run db:migrate` against the local seeded database, then `npm run dev`. Open [Genie](http://localhost:3000/genie). All orders are simulated.

## 1. Follow a Hinglish request

Open **Ask Genie**. Try these messages in order.

| Message | What to look for |
| --- | --- |
| `mujhe dosa 500 ke andar dikhao bina moongfali ke` | Dosa options up to ₹500 with listed peanuts excluded |
| `isse sasta dikhao` | A cheaper option if one exists |
| `pehla wala add kar do` | A preview for the first available choice |
| `haan` | Another preview. The order remains unplaced. |
| `yes` | Explicit approval of that preview. Totals above ₹2,000 need a second approval. |
| `mera order kaha hai` | Current simulated order status |

Read [hinglish.ts](../src/genie/hinglish.ts) for the supported Roman Hindi phrases. The [stream route](../src/app/api/genie/route.ts) recognizes translated requests before optional model classification. The [agent](../src/genie/agent.ts) checks the original and normalized messages for suspicious instructions and uses the existing parser and MCP tools. A translated phrase never becomes checkout consent. Most replies are in English.

## 2. Speak, check and send

Choose **Dictate** in chat and allow microphone access in a compatible browser. Speak a short request such as “Show me dosa under four hundred rupees”. Check how the browser transcribed the amount and use digits for the budget. Edit the draft and press Send. After adding a dish, select **Read aloud** and listen for the quantity, restaurant, total and ETA. Stop reading before dictating a reply.

[Voice](../src/app/genie/voice.tsx) uses the browser's Indian English speech recognition and speech synthesis. Recognition can depend on the browser's online service. Twiggy receives submitted text only. The microphone never submits a message. Typing remains available when recognition or playback fails.

## 3. Try a group with two browser sessions

1. In the first session choose **Group**, select a restaurant and create a group. Copy the invite link.
2. Open the link in a private window. Set your preferences and city before joining. Reopen **Group** after editing preferences. Use the same city as the host.
3. Each member adds their own dishes. Seats identify contributors. Shared picks refresh every six seconds. Only the contributor can reduce their quantity.
4. The host needs an empty personal cart. Choose **Lock basket and review** and check the total in Genie. Clear the cart to reopen editing or approve the preview to place one simulated order.
5. For a safety check, change one participant’s saved allergens after preview. A conflict blocks checkout. Clear the host cart, remove incompatible picks, and review again.

The [browser component](../src/app/genie/group.tsx) sends authenticated requests to [the group route](../src/app/api/groups/route.ts). [Group actions](../src/domain/commerce/groups.ts) serialize changes on one database row. [Group safety](../src/domain/commerce/groupSafety.ts) reads the saved diet, city and allergen exclusions of each joined member. A shared dish must pass everyone's checks. Only the filtered menu, anonymous seats and basket details are shared. Members can infer some restrictions from menu changes.

The [migration](../db/005_groups.sql) stores groups, members and picks. Invites expire after two hours and admit up to 12 people. Anyone with the link and a matching city can join an open group using a guest session. Share it privately. A localhost link works on the serving computer. The host owns the final order and tracking.

## 4. Inspect recommendations

On Explore, set **Weather** to **Hot**, **Rainy** or **Cool**. The default **Time only** uses India time. [The ranking function](../src/genie/context.ts) starts with the eligible catalog, applies the saved budget, then ranks dishes by selected weather, meal period, rating and price. Weather is a manual choice. Selecting a suggestion opens dish results without changing the cart.

## Verify locally

From the repository root, with the server running on port 3000 and a local PostgreSQL role allowed to create temporary test schemas, run the following.

```sh
export TWIGGY_URL=http://127.0.0.1:3000
export TWIGGY_API="$TWIGGY_URL/api"
export TEST_DATABASE_URL="$(node --env-file=.env -p 'process.env.DATABASE_URL')"
npm run typecheck
npm test
npm run test:ui
npm run test:genie
npm run test:mcp
.venv/bin/python -m unittest discover -s py/tests
```

The database tests create isolated schemas. HTTP tests create guest accounts and simulated orders on the local server. The voice regression substitutes browser speech APIs to verify the draft and confirmation boundary. A real microphone and audible playback require a manual browser check.

## How much did the voice test prove?

The first readback test failed because the code checked the browser object but constructed speech through a different reference. It now uses the same object for both. The next check is whether real devices read quantities and mixed-language requests clearly.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#the-speech-test-could-not-read-a-preview)
