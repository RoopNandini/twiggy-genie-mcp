# Phase 6.5B · Exploring the storefront

Follow [local setup](../README.md#local-setup) and open [Genie](http://localhost:3000/genie). If Next.js prints a different port, use that port throughout this guide.

## Try a complete order

1. Start in **Explore**. The city selector and account icon open Preferences. A new guest starts in Bengaluru with a vegetarian profile.
2. Search for “dosa” or select its picture. Combine a price limit with a rating or delivery filter. All active filters apply to the same dish. Clear the filters to return to the broader menu.
3. Select a heart and open **Saved**. Saved restaurants stay in the current browser session and clear when you switch accounts. Availability still follows your profile.
4. Open a restaurant. Its matching menu includes price, spice level, dish rating, estimated delivery and listed allergens. The imagery illustrates food categories. It cannot verify ingredients.
5. Add a dish. **View cart** opens the shared cart. Change the quantity and check the budget indicator. If you switch restaurants, the menu asks you to confirm replacing the cart.
6. **Review order** opens Genie with a fresh preview. Send yes to confirm or no to keep the cart. Above ₹2,000, a separate second approval is required.
7. Follow delivery from the cart. In **Orders**, choose **Order again** with an empty cart. Check the new total before approving. You can return to **Explore** without losing the chat.

## Read the code in this order

| File | What to trace |
| --- | --- |
| [page.tsx](../src/app/genie/page.tsx) | The page owns the current view, token, chat, approval, cart drawer and live tracking. Look for the shared send function. |
| [explore.tsx](../src/app/genie/explore.tsx) | The component fetches eligible restaurants or order history. It filters dishes, sorts restaurants, opens a menu and passes actions to the page. |
| [market.css](../src/app/genie/market.css) | Layout rules for different screen widths, image placement, dialogs and the floating assistant. |
| [covers.ts](../src/app/genie/covers.ts) and [food images](../public/food) | `featureRestaurants` chooses a matching dish. Its name selects an illustrative photo from three sheets of 20 images. Changing filters can change the featured dish, photo, price and ETA together. |
| [Catalog route](../src/app/api/genie/catalog/route.ts) | Profile restrictions and chat exclusions apply before results reach the browser. |
| [Orders route](../src/app/api/orders/route.ts) | The history query is scoped to the authenticated account. |
| [agent.ts](../src/genie/agent.ts) | Search for “reorder” to see how past items go through current menu checks, cart locking and a new preview. |
| [Chat route](../src/app/api/genie/route.ts) | The server handles reorder commands locally and keeps order identifiers out of model requests for those commands. |
| [HTTP tests](../tests/genie.http.mjs) | The storefront tests verify the served page, imagery, exclusions, history isolation, fresh approval and changed diet. |

## Verify locally

With the seeded application running on port 3000, run these commands from the repository root. HTTP tests use fresh accounts and create simulated orders.

```sh
npm run typecheck
TWIGGY_URL=http://127.0.0.1:3000 npm run test:genie
TWIGGY_URL=http://127.0.0.1:3000 .venv/bin/python py/evals.py
```

The HTTP suite checks server responses and markup. Visual layout, touch targets and keyboard interactions require browser inspection.

## Why can the dish and restaurant name sound unrelated?

The dataset assigns some restaurants surprising menus. The card now takes the image, price and ETA from one eligible dish. Verified photos for each dish ID would reduce repetition when customers narrow the results.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#a-restaurant-card-showed-the-wrong-food-for-the-customer)
