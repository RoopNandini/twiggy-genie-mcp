# Phase 2 · From a menu to a simulated delivery

Trace one Mysore Masala Dosa through the API. The [Phase 1 identity](PHASE_1.md) determines whose city, cart and order the server uses. All orders here are local simulations. Phase 3 added mandatory previews and profile checks. The example below includes those updates. See the [checkout guide](PHASE_3.md) for the approval rules.

## Read these files in order

| File | What to follow |
|---|---|
| [scripts/migrate.mjs](../scripts/migrate.mjs) | Creates identity and catalog tables before installing [commerce SQL](../db/002_commerce.sql). Cart items refer to real dishes. Order rows keep the prices and quantities that were purchased. |
| [Restaurant search](../src/app/api/restaurants/route.ts) and [menu](../src/app/api/restaurants/%5Bid%5D/menu/route.ts) | The route authenticates the request and passes the verified user ID to [catalog.ts](../src/domain/commerce/catalog.ts). Search returns restaurants grouped with matching dishes. A menu returns one restaurant. |
| [Cart route](../src/app/api/cart/route.ts) | Validates a dish ID and quantity. [cart.ts](../src/domain/commerce/cart.ts) uses catalog prices to compute subtotals and locks the user's cart while making changes. |
| [Checkout](../src/app/api/orders/route.ts) | Calls checkout in cart.ts. It locks the cart, rechecks availability, snapshots the items and clears the cart in one transaction. A second simultaneous checkout finds an empty cart. |
| [Tracking](../src/app/api/orders/%5Bid%5D/route.ts) and [cancellation](../src/app/api/orders/%5Bid%5D/cancel/route.ts) | Both call [tick](../src/domain/commerce/orders.ts) to calculate the current stage from PostgreSQL time. |
| [Integration tests](../tests/commerce.test.ts) | Uses a temporary schema and controlled menu prices, closing times and order ages. Look for age() to see how tests avoid waiting a minute. |

## How the delivery estimate works

Start with the [D0001 database query](PHASE_0.md#2-trace-one-real-dish). The restaurant row supplies latitude and longitude. The dish row supplies 10 minutes of preparation. The customer profile supplies a city and an optional address.

1. In [catalog.ts](../src/domain/commerce/catalog.ts), find `travelMinutes`. A numeric pair such as `12.9716,77.5946` sets the destination. An empty address or ordinary street name uses the city reference point. The app does not currently translate street names to coordinates.
2. The function measures straight-line distance across the Earth's surface. At an assumed 20 km/h, each kilometre takes 3 minutes. Round the travel time up to the next whole minute.
3. For D0001 and the default Bengaluru point, the trip takes 25 minutes. Add 10 minutes of cooking for a **35-minute estimate**. Another dish from R001 can have a different estimate because preparation times vary.
4. In [cart.ts](../src/domain/commerce/cart.ts), find `Math.max`. The cart assumes parallel preparation. A 10-minute dish and a 15-minute dish with a 25-minute trip give 40 minutes in total.
5. In [orders.ts](../src/domain/commerce/orders.ts), find `elapsed`. The simulated tracker advances every 15 seconds so you can watch a demo. It runs independently of the estimated travel and preparation minutes.

**Try a prediction.** If the delivery coordinates exactly equal the restaurant coordinates, the computed trip takes zero minutes. The displayed ETA still includes preparation. See [the location limitation](LESSONS.md#different-addresses-gave-the-same-eta) for how this could improve.

## Run the example

With local Postgres running, use the [setup instructions](../README.md#local-setup) for a fresh checkout. If you completed Phase 1, run these from the project root.

```sh
source .venv/bin/activate
python py/seed.py
npm run db:migrate
npm run dev
```

In a second terminal, create a disposable Bengaluru user and define a helper that sends the bearer token. Keep this terminal open for the remaining commands.

```sh
API=http://localhost:3000/api
TOKEN=$(curl -fsS "$API/eval/token" -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":[],"budget":500}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
twiggy_api() {
  curl -sS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"
}
twiggy_api "$API/restaurants?cuisine=South%20Indian&diet=veg&max_price=350&min_rating=4&max_eta=60" | python3 -m json.tool
twiggy_api "$API/restaurants/R001/menu" | python3 -m json.tool
```

Look for D0001. It costs ₹343. With an empty address, the estimated travel time is 25 minutes from R001 to the Bengaluru reference point. Ten minutes of prep makes a 35-minute ETA.

- Search uses the profile city and excludes closed restaurants. Cuisine matches case-insensitively. min_rating applies to restaurants. min_price, max_price, diet and max_eta must match the same dish. Boundaries are inclusive.
- Jain matches Jain dishes. Veg includes Jain. Eggetarian also includes egg. Nonveg allows all four categories. Omitting diet keeps the profile restrictions.
- For a precise destination, use a profile address formatted as latitude,longitude. Other addresses use the city center. Travel uses straight-line distance on a sphere, at 20 km/h rounded up to whole minutes. This approximation does not account for traffic. Multiple dishes cook in parallel, so the cart uses the longest prep time plus one trip.

### Change the cart

```sh
twiggy_api -d '{"dish_id":"D0001","quantity":2}' "$API/cart"
twiggy_api -X PUT -d '{"dish_id":"D0001","quantity":1}' "$API/cart"
twiggy_api "$API/cart"
```

POST adds units. PUT sets the quantity. Expect ₹686 followed by ₹343. PUT with zero removes a line. DELETE /api/cart clears all lines. A cart holds up to 99 units per dish from one restaurant. If the restaurant closes, the cart remains visible and can be cleared, but checkout returns 409.

### Place and track an order

```sh
PREVIEW=$(twiggy_api -X POST "$API/orders/preview")
printf '%s\n' "$PREVIEW" | python3 -m json.tool
```

After reviewing the ₹343 preview, submit the confirmation ID.

```sh
ID=$(printf '%s' "$PREVIEW" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).confirmation_id')
ORDER=$(twiggy_api -d "{\"confirmation_id\":\"$ID\"}" "$API/orders" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).id')
twiggy_api "$API/orders/$ORDER"
twiggy_api "$API/cart"
```

The cart should now be empty. Repeat the tracking command at different times. The simulator uses an accelerated clock independent of the displayed food ETA.

| Seconds since placement | Status | Cancellation |
|---|---|---|
| 0–14 | PLACED | Allowed |
| 15–29 | ACCEPTED | Allowed |
| 30–44 | PREPARING | Rejected |
| 45–59 | OUT_FOR_DELIVERY | Rejected |
| 60+ | DELIVERED | Rejected |

Tracking or cancelling advances the stored status to the current stage. No background process needs to stay running. To try cancellation, add a dish and place another order, then run this before 30 seconds elapse.

```sh
twiggy_api -i -X POST "$API/orders/$ORDER/cancel"
twiggy_api "$API/orders/$ORDER"
unset TOKEN ORDER API PREVIEW ID
unset -f twiggy_api
```

A cancelled order stays CANCELLED. Repeating a successful cancellation is harmless. A late attempt returns 409 even if nobody tracked the order. A different user receives 404 for the same ID.

## Check your understanding

Why does checkout recheck the restaurant when the cart already passed the check? A restaurant can close between those requests. Why does cancellation call tick first? An order can start preparation while the user is away.

Run the combined identity and commerce suite with a dedicated local test database. Create twiggy_test once if needed. The tests load their own fixtures.

```sh
TEST_DATABASE_URL=postgresql://localhost:5432/twiggy_test npm test
```

## How accurate is the estimate?

For R001, an empty address and the text `Koramangala` both give 25 minutes of travel. Entering the restaurant’s own coordinates `13.04221,77.61355` gives zero travel minutes. Explore now labels the city-centre fallback. Choose **Use my location** in Preferences to save a point instead.

[File map](START_HERE.md#find-the-code) · [Related lessons](LESSONS.md#different-addresses-gave-the-same-eta)
