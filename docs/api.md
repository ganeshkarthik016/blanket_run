# Blanket Run API contract (v1)

**The contract between frontend and backend.** The frontend and its mocks (`frontend/src/mocks/`) build against this file. The backend returns exactly these shapes.
If something must change, change this file first and tell the team.

- Base URL (local): `http://localhost:4000/api/v1`
- Base URL (AWS): `https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/api/v1`
- Health check (no sign-in): [`https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/health`](https://dmnu7xpt6a.execute-api.ap-south-1.amazonaws.com/health)
- Every `/api/v1` call needs a signed-in user, except `GET /health` and the public `GET /stats`:
  - On AWS: header `Authorization: Bearer <Cognito id token>` (the frontend's `api.js` adds it)
  - Locally without Cognito: header `x-dev-user: <userId>:<role>`, e.g. `x-dev-user: vol_1:volunteer`
- Body and responses are JSON. Quantities are whole numbers. Times are ISO strings (`2026-12-17T10:30:00.000Z`) except `claimExpiresAt`, which is epoch milliseconds.

## Response shape

Success:

```json
{ "statusCode": 200, "data": { }, "message": "Board fetched", "success": true }
```

Error:

```json
{ "success": false, "message": "Only 10 left", "code": "STOCK_SHORT", "errors": [{ "availableNow": 10 }] }
```

The frontend's `api.js` returns `data` directly on success, and puts `{ success, message, code, errors }` on `error.api` on failure.

## Error codes

| HTTP | code | When | What the UI does |
|---|---|---|---|
| 400 | `BAD_REQUEST` | Body failed validation. `errors` = `[{ path, message }]` | Show the message next to the field |
| 400 | `VALIDATION` | A model rule failed (e.g. bad enum) | Show message |
| 400 | `NO_PIN` | Provider or shelter has no map pin yet | Send them to set their pin |
| 401 | `UNAUTHORIZED` | Not signed in, or token expired | Go to login |
| 403 | `FORBIDDEN` | Wrong role, or not your item | Show message |
| 404 | `NOT_FOUND` | Item does not exist | Show message |
| 409 | `STOCK_SHORT` | Claim asked for more than is free. `errors[0].availableNow` | "Only N left, claim N?" |
| 409 | `NEED_FULL` | Need has no room. `errors[0].roomNow` | "This shelter is covered" (or offer roomNow) |
| 409 | `CLAIM_LIMIT` | Volunteer already holds 2 active claims | "Finish an active pickup first" |
| 409 | `CLAIM_NOT_ACTIVE` | Claim already picked up, cancelled, expired or delivered | Refetch and show the new state |
| 409 | `WRONG_CODE` | Handoff code wrong. `errors[0].attemptsLeft` | "Wrong code, N tries left" |
| 409 | `CODE_LOCKED` | 5 wrong codes | "Ask the shelter to confirm" |
| 400 | `PICKUP_CODE_NEEDED` | Pickup sent without the collection point's code | Ask for the code |
| 409 | `PICKUP_CODE_LOCKED` | 5 wrong pickup codes | "Ask the collection point for a new code" |
| 409 | `PICKUP_CODE_CHANGED` | The collection point replaced the code meanwhile | "Check the current code" |
| 409 | `CODE_CHANGED` | The shelter replaced its handoff code meanwhile | "Check the current code" |
| 409 | `NOT_OVERDUE` | Report not delivered before the trip's `deliverBy`. `errors[0].deliverBy` | Wait until the trip is overdue |
| 409 | `CHANGE_PENDING` | Deliver tried while the shelter's change is not answered | Show the reroute / return prompt |
| 409 | `NEED_CLOSED` | Editing a need that is CANCELLED or FULFILLED | Refresh |
| 409 | `BUSY` | Too many changes at the same moment | "Try again" (retry once after a second) |
| 400 | `ITEM_MISMATCH` | Bundle and need are different items | Should not happen from the board; refresh |
| 500 | `INTERNAL` | Bug | Show "Something went wrong" |

## Objects

### User

```json
{
  "userId": "vol_1",
  "role": "volunteer",
  "name": "Arjun Rao",
  "email": "arjun@example.com",
  "phone": "+919800000001",
  "lat": 23.1765,
  "lng": 79.9339,
  "homeLat": 23.1700,
  "homeLng": 79.9300,
  "lastLat": 23.1771,
  "lastLng": 79.9412,
  "lastSeenAt": "2026-12-17T10:30:00.000Z",
  "activeClaims": 1,
  "createdAt": "2026-12-17T08:00:00.000Z",
  "updatedAt": "2026-12-17T10:30:00.000Z"
}
```

`role`: `provider` | `shelter` | `volunteer`. `lat/lng` is the fixed pin (providers and shelters). `last*` fields only exist for volunteers who shared location.

### Bundle (stock at a collection point)

```json
{
  "bundleId": "bdl_01JFA1",
  "providerId": "prov_1",
  "itemType": "blanket",
  "category": "adult",
  "itemKey": "blanket#adult",
  "total": 30,
  "available": 12,
  "reserved": 8,
  "inTransit": 10,
  "delivered": 0,
  "adjusted": 0,
  "lat": 23.1815,
  "lng": 79.9864,
  "createdAt": "2026-12-17T09:00:00.000Z",
  "updatedAt": "2026-12-17T10:00:00.000Z"
}
```

`itemType`: `blanket` | `jacket`. `category`: `adult` | `kids`. Always: `total = available + reserved + inTransit + delivered + adjusted`.

### Need (public: what volunteers and providers see)

```json
{
  "needId": "ned_01JFB1",
  "shelterId": "shel_1",
  "itemType": "blanket",
  "category": "adult",
  "itemKey": "blanket#adult",
  "qtyNeeded": 20,
  "qtyCommitted": 8,
  "qtyDelivered": 0,
  "qtyOpen": 12,
  "urgency": "URGENT",
  "status": "OPEN",
  "lat": 23.1667,
  "lng": 79.9500,
  "version": 1,
  "createdAt": "2026-12-17T08:30:00.000Z",
  "updatedAt": "2026-12-17T09:45:00.000Z"
}
```

`urgency`: `LOW` | `HIGH` | `URGENT`. `status`: `OPEN` | `COVERED` | `FULFILLED` | `CANCELLED`.
Progress bar for a shelter: delivered = `qtyDelivered`, on the way = `qtyCommitted`, still open = `qtyOpen`.

### Need (owner: what the shelter sees on its own needs)

Same as above plus:

```json
{ "handoffCode": "4821", "codeAttempts": 0, "notifiedVolunteerIds": ["vol_1", "vol_3"] }
```

### Claim (one trip)

```json
{
  "claimId": "clm_01JFC1",
  "bundleId": "bdl_01JFA1",
  "needId": "ned_01JFB1",
  "volunteerId": "vol_1",
  "providerId": "prov_1",
  "shelterId": "shel_1",
  "qty": 8,
  "status": "CLAIMED",
  "claimExpiresAt": 1797496200000,
  "scheduleName": "expire-clm_01JFC1",
  "pickedUpAt": null,
  "deliveredAt": null,
  "parentClaimId": null,
  "pendingChange": null,
  "deliverBy": null,
  "overdue": false,
  "createdAt": "2026-12-17T10:00:00.000Z",
  "updatedAt": "2026-12-17T10:00:00.000Z"
}
```

`status`: `CLAIMED` | `PICKED_UP` | `DELIVERED` | `CANCELLED` | `EXPIRED` | `RETURNING` | `RETURNED` | `NOT_DELIVERED`.
`deliverBy` (epoch ms) is set at pickup; `overdue` is true once a `PICKED_UP` or `RETURNING` trip passes it.
Pickup code: only the trip's collection point sees `pickupCode` (while `CLAIMED`), or `pickupLocked: true` after 5 wrong tries. Volunteers and shelters never receive it.
Countdown = `claimExpiresAt - Date.now()` while `CLAIMED`.
`pendingChange` is set when the shelter cuts its need after pickup: `{ "dropHere": 10, "surplus": 10, "suggestedNeedId": "ned_01JFB2" }`. Show the reroute / return prompt when it is not null.
Fields with no value may be missing instead of `null`. Treat both the same.

### Suggestion (a card on the volunteer board)

```json
{
  "bundle": { "...Bundle" },
  "need": { "...Need (public)" },
  "maxQty": 12,
  "tripKm": 4.8,
  "toDonorKm": 1.2,
  "etaMin": 14
}
```

`maxQty` = the most this volunteer can claim (stepper max). `toDonorKm` is `null` when the volunteer's location is unknown.

### Notification

```json
{
  "userId": "vol_1",
  "sk": "2026-12-17T10:00:00.000Z#ntf_01JFD1",
  "notifId": "ntf_01JFD1",
  "type": "NEW_PICKUP",
  "title": "Urgent: a shelter needs help",
  "message": "12 adult blankets needed, stock is near you",
  "needId": "ned_01JFB1",
  "bundleId": "bdl_01JFA1",
  "read": false,
  "createdAt": "2026-12-17T10:00:00.000Z"
}
```

`type`: `NEW_PICKUP` | `CLAIM_MADE` | `CLAIM_EXPIRING` | `CLAIM_RELEASED` | `PICKED_UP` | `NEED_CHANGED` | `REROUTED` | `RETURN_COMING` | `DELIVERED`. Use `notifId` (or `sk`) to mark it read.

### StockMovement (ledger row)

```json
{
  "bundleId": "bdl_01JFA1",
  "sk": "2026-12-17T10:00:00.000Z#mov_01JFE1",
  "moveId": "mov_01JFE1",
  "from": "available",
  "to": "reserved",
  "qty": 8,
  "claimId": "clm_01JFC1",
  "needId": "ned_01JFB1",
  "actorId": "vol_1",
  "reason": "claim",
  "createdAt": "2026-12-17T10:00:00.000Z"
}
```

`from` is missing for a donation. `reason`: `donation`, `claim`, `cancel`, `expire`, `pickup`, `count at pickup`, `deliver`, `need lowered`, `reroute`, `return`, `adjust`.

## Endpoints

### Me

| | |
|---|---|
| `GET /me` | All roles. **200** `data`: User. **404** `NOT_FOUND` if the profile isn't created yet |
| `PATCH /me` | All roles. Body (any subset): `{ "name", "phone", "lat", "lng", "homeLat", "homeLng", "travelKm" }`. `travelKm` (km or `null` for any distance): the volunteer's limit for both legs, to the pickup and pickup to shelter. **200** `data`: User |
| `POST /me/location` | Volunteer with at least one `PICKED_UP` claim. Body `{ "lat": 23.17, "lng": 79.94 }`. **200** `data`: `{ "lat", "lng", "at" }`; **409** `LOCATION_NOT_ACTIVE` if no picked-up delivery remains. The frontend starts tracking only during a picked-up delivery and sends changed positions at most every 20 s. |

### Board

| | |
|---|---|
| `GET /board?lat=23.17&lng=79.94` | All roles. `lat/lng` optional (volunteer's position). **200** `data`: `{ "needs": [Need public], "bundles": [Bundle], "suggestions": [Suggestion] }`. `suggestions` is empty for providers and shelters. Sorted: urgency, oldest need, shortest trip |
| `GET /integrity` | All roles. **200** `data`: `{ "ok": true, "bundles": 4, "broken": [], "mismatches": [], "totals": { "total", "available", "reserved", "inTransit", "delivered", "adjusted" } }`. `broken`: bundles whose buckets don't add up. `mismatches`: bundles or needs that disagree with their claims |

### Login (local only)

Only mounted when `IS_LOCAL=true`. On AWS these return 404 and Cognito does sign up and log in.
Send the token back as `Authorization: Bearer <token>` (valid 7 days). `x-dev-user` still works too.

| Call | Notes |
| --- | --- |
| `POST /auth/register` | No auth. Body `{ "name", "email", "role": "volunteer" \| "shelter" \| "provider", "lat"?, "lng"?, "phone"? }`. **201** `data`: `{ user, token }`. **409** `EMAIL_TAKEN` |
| `POST /auth/login` | No auth, no password (local only). Body `{ "email" }` or `{ "userId": "vol_1" }` for seed users. **200** `data`: `{ user, token }`. **404** `USER_NOT_FOUND` |

### Impact (public, no sign-in)

| Call | Notes |
| --- | --- |
| `GET /stats` | No auth. Counts only, no names or places, cached 60 s. **200** `data`: `{ "blanketsDelivered", "jacketsDelivered", "deliveries", "sheltersHelped", "volunteersActive", "avgDeliveryMin", "urgentOpen", "stockMismatches", "updatedAt" }` |

### Places

| Call | Notes |
| --- | --- |
| `GET /places` | All roles. **200** `data`: `[{ "userId", "role", "name", "lat", "lng" }]` for every provider and shelter. Use it to show names instead of `providerId` / `shelterId` |

### Race test (only when `DEMO_MODE=true`, otherwise 404)

| Call | Notes |
| --- | --- |
| `POST /demo/race` | All roles. Body `{ "stock": 30, "volunteers": 20, "qty": 5 }` (all optional). Runs `volunteers` real claims at once on a throwaway bundle, retries BUSY up to 3 times, then releases and writes off the test stock. **200** `data`: `{ won, expectedWinners, rejected, rejectedBy, reserved, oversold, retries, tookMs, checks: { nothingOversold, bucketsAddUp, claimsMatchReserved, needMatchesReserved, onlyExpectedErrors }, balanced, allStockClaimed, cleanedUp, attempts: [{ volunteerId, won, code?, retries, ms }] }` |

### Bundles (provider only)

| | |
|---|---|
| `GET /bundles/mine` | **200** `data`: `[Bundle]`, newest first |
| `POST /bundles` | Body `{ "itemType": "blanket", "category": "adult", "qty": 30 }`. **201** `data`: Bundle. **400** `NO_PIN` |
| `POST /bundles/:bundleId/adjust` | Body `{ "qty": 5, "reason": "5 were damaged" }`. **200** `data`: Bundle |
| `GET /bundles/:bundleId/history` | **200** `data`: `{ "bundle": Bundle, "movements": [StockMovement] }`, oldest first |
| `GET /bundles/:bundleId/claims` | **200** `data`: `[Claim]` on this bundle, newest first (who is coming to collect, returns to confirm) |

### Needs (shelter only)

| | |
|---|---|
| `GET /needs/mine` | **200** `data`: `[Need owner]`, newest first |
| `POST /needs` | Body `{ "itemType": "blanket", "category": "adult", "qty": 20, "urgency": "URGENT" }`. **201** `data`: Need owner. **400** `NO_PIN` |
| `PATCH /needs/:needId` | Body `{ "qty": 10 }` and/or `{ "urgency": "HIGH" }`. **200** `data`: Need owner. Lowering first shrinks claims not picked up yet (newest first), then sends a reroute / return prompt to volunteers on the road. Cannot go below `qtyDelivered`. **409** `NEED_CLOSED` / `BUSY` |
| `POST /needs/:needId/reset-code` | Only after the handoff code locked. **200** `data`: `{ "handoffCode" }`. **409** `CODE_CHANGED` |
| `DELETE /needs/:needId` | **200** `data`: Need owner with `status: "CANCELLED"` |
| `GET /needs/:needId/claims` | **200** `data`: `[Claim]` toward this need, newest first (incoming trips; use `GET /claims/:claimId/track` for a live dot) |

### Claims

| | |
|---|---|
| `GET /claims/mine` | Volunteer. **200** `data`: `[Claim]`, newest first, each with the bundle's `itemType` and `category` added |
| `POST /claims` | Volunteer. Body `{ "bundleId", "needId", "qty": 8 }`. **201** `data`: Claim (`CLAIMED`). **409** `STOCK_SHORT` / `NEED_FULL` / `CLAIM_LIMIT` |
| `POST /claims/:claimId/cancel` | Volunteer. **200** `data`: Claim (`CANCELLED`). **409** `CLAIM_NOT_ACTIVE` |
| `POST /claims/:claimId/pickup` | Volunteer. Body `{ "counted": 8, "code": "1234" }`: `counted` between 1 and the claimed qty (lower if the shelf was short), `code` is the collection point's pickup code. **200** `data`: Claim (`PICKED_UP`, `qty` = counted, `deliverBy` set). **400** `PICKUP_CODE_NEEDED`. **409** `WRONG_CODE` / `PICKUP_CODE_LOCKED` / `PICKUP_CODE_CHANGED` |
| `POST /claims/:claimId/reset-pickup-code` | The trip's provider, only after the code locked. **200** `data`: `{ "claimId", "pickupCode" }`. **409** `PICKUP_CODE_CHANGED` if it is not locked |
| `POST /claims/:claimId/not-delivered` | The trip's shelter (delivery) or provider (delivery or return), only once `overdue`. Items move inTransit -> adjusted, the need reopens, the volunteer is freed. **200** `data`: Claim (`NOT_DELIVERED`). **409** `NOT_OVERDUE` / `CLAIM_NOT_ACTIVE` |
| `POST /claims/:claimId/deliver` | Volunteer. Body `{ "code": "4821" }`. **200** `data`: Claim (`DELIVERED`). A late delivery still works until someone reports the trip. **409** `WRONG_CODE` / `CODE_LOCKED` / `CODE_CHANGED` / `CHANGE_PENDING` |
| `POST /claims/:claimId/resolve` | Volunteer. Body `{ "choice": "reroute", "targetNeedId": "ned_01JFB2" }` or `{ "choice": "return" }`. **200** `data`: `{ "claim": Claim, "child": Claim or null }`. Part of the load moves: `child` is the new trip for the extra and `claim` keeps `dropHere`. The whole load moves: `child` is null and `claim` itself changes shelter (reroute) or becomes `RETURNING` (return). **409** `NEED_FULL` if the target filled up |
| `GET /claims/:claimId/reroute-options?lat=&lng=` | Volunteer, while the trip has a `pendingChange`. Up to 3 nearest open requests for the same item with room for the whole surplus, nearest first (from `lat,lng` if given, else from the old shelter). **200** `data`: `[{ "needId", "shelterId", "qtyOpen", "urgency", "lat", "lng", "km" }]` |
| `POST /claims/:claimId/return` | Volunteer, on a `RETURNING` trip. Body `{ "code": "1234" }`: the collection point's return code (shown to the collection point as `pickupCode`). Items go inTransit -> available and are back on the board. **200** `data`: Claim (`RETURNED`). **409** `WRONG_CODE` / `PICKUP_CODE_LOCKED` / `PICKUP_CODE_CHANGED` |
| `POST /claims/:claimId/confirm-return` | Provider, only needed for returns without a return code. **200** `data`: Claim (`RETURNED`) |
| `GET /claims/:claimId/track` | The volunteer, its shelter or its provider. **200** `data`: `{ "claimId", "status", "live": true, "lat", "lng", "lastSeenAt", "kmToShelter": 1.2, "etaMin": 6 }`. When not on the road: `{ "claimId", "status", "live": false }` |

### Notifications

| | |
|---|---|
| `GET /notifications` / `GET /notifications?unread=1` | All roles. **200** `data`: `[Notification]`, newest first, max 50 |
| `POST /notifications/read` | Body `{ "ids": ["ntf_..."] }`, `{ "sks": ["..."] }` or `{ "all": true }`. **200** `data`: `{ "marked": 3 }` |

## WebSocket (live push)

Connect: `wss://<id>.execute-api.ap-south-1.amazonaws.com/dev?token=<id token>` (URL from the deploy output). Locally there is no socket: poll every 5 s instead.

Messages from the server (JSON):

| Message | Do |
|---|---|
| `{ "type": "board.changed", "needId"?, "bundleId"?, "claimId"? }` | Refetch `GET /board` (or your own list) |
| `{ "type": "notification", "notification": Notification }` | Toast + bump the bell |
| `{ "type": "claim.updated", "claimId", "status" }` | Refetch that claim / trip card |
| `{ "type": "location", "claimId" }` | Refetch the status-checked `GET /claims/:claimId/track` endpoint for the volunteer's current position |

On reconnect, refetch once. The socket never replaces the REST calls: it only says "something changed".
