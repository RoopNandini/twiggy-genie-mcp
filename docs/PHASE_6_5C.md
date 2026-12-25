# Phase 6.5C · Storefront interactions and recovery

## What the tests exercise

The [interaction suite](../tests/storefront.dom.cjs) mounts the React page in jsdom, a browser-like test environment. Tests marked `live server` call Next.js and PostgreSQL. Other tests use controlled responses or check functions directly.

| Scenario | Expected result |
| --- | --- |
| Search a menu | The count reflects visible dishes. Each Add button names its dish. |
| Combine filters and save a restaurant | The same dish must satisfy all filters. Reset clears search while retaining the saved restaurant. |
| Close Preferences without saving | The next opening restores the saved city and clears the account token field. |
| Open Genie using Enter | Focus moves into the composer. An unsent draft survives a trip to Explore. |
| Retry a failed catalog load | A successful retry reuses the existing guest. |
| Add, edit, decline, review and approve | Two dosas cost ₹686. Declining preserves the cart. Reordering requires a new review. |
| Switch restaurants | Replacement requires an explicit second action. An unseen approval cannot accompany a later yes. |
| Lose the response stream | The client reads the cart again without resending the mutation. |
| Double-click high-value approval | Six dosas cost ₹2,058. Two distinct prompts result in one order. |
| Lose the stream and the recovery read | The cart stays unavailable until a refresh succeeds. |
| Filter a misleading restaurant name | The photo, price and first menu entry describe the same eligible dish. |
| Dictate and read back a preview | Speech fills an editable draft. Readback never sends a confirmation. |
| Change weather or budget | Suggestions stay within the supplied catalog and budget. |
| Share a group basket | The host gets a preview and still needs to approve the order. |

## Run the tests

Use the [local setup](../README.md#local-setup) with a seeded database and installed development dependencies. Run these commands from the repository root.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1 --port 3003
```

If the preview is running, use the following command in another terminal. Live tests create guest accounts and simulated orders.

```sh
TWIGGY_URL=http://127.0.0.1:3003 npm run test:ui
```

Run the offline cases without PostgreSQL or a server.

```sh
node --require tsx/cjs --test --test-skip-pattern='live server' tests/storefront.dom.cjs
```

## Follow one failure through the code

A user adds a dish and the server commits the cart change. The network drops before the browser receives the final response. Repeating the request could add a second serving.

1. [The stream reader](../src/app/genie/client.ts) reports an interruption when the response ends without a completion event.
2. [The page](../src/app/genie/page.tsx) clears checkout approval and requests the account snapshot. A successful response restores the cart, latest order reference and favorite.
3. If that request fails, the page shows **Cart unavailable** and disables submission. **Refresh cart** reads the account again.
4. The test verifies a single submitted message and checks that a new preview is required.

[The discovery component](../src/app/genie/explore.tsx) owns menu filtering, replacement prompts and saved restaurants. [The stylesheet](../src/app/genie/market.css) enlarges touch controls on narrow screens.

## Browser checks

jsdom does not calculate layout, paint CSS or implement native dialog behavior. The suite substitutes basic dialog open and close behavior. Use a real browser to check the following separately.

- At phone width, inspect header wrapping, horizontal scrolling, menu actions and the on-screen keyboard.
- At desktop width, check the chat sidebar, cart drawer, focus outlines and that Escape returns focus to the opening control.
- With larger text, confirm long dish names, prices, approval prompts and trace details remain readable.

## What does a passing interaction test miss?

A phone preview revealed uneven rating placement and a clipped search hint even though the click tests passed. Mobile ratings now sit over the image and the hint is shorter. Automated screenshot comparisons at 320 and 390 pixels would catch similar layout changes.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#risks-covered-by-tests)
