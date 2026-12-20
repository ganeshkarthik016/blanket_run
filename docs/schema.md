# Blanket Run: DynamoDB schema

7 tables, all on-demand (pay per request). Names are `br-<stage>-<Table>` (e.g. `br-dev-Bundles`, `br-local-Bundles`).

**Source of truth:** one `backend/src/models/*.model.js` per table, written like Mongoose models (`new Schema`, `pre("save")`, `methods`, `statics`, `model()`). Keys and indexes are declared on the fields (`hashKey`, `rangeKey`, `index: { name, rangeKey }`).
After changing a key or index, run `npm run gen:tables` to regenerate `backend/resources/dynamodb.yml`.

## The one rule

Every bundle obeys:

```
total = available + reserved + inTransit + delivered + adjusted
```

Buckets change **only** inside `services/stock.service.js`, and every change is **one** `TransactWriteItems` that also writes a `StockMovements` row. `GET /integrity` checks the rule for every bundle.

## Tables

### Users: one row per user
| Key | |
|---|---|
| PK | `userId` (Cognito `sub`) |
| GSI `byRole` | `role` + `userId`: list volunteers for nearby pings |

| Attribute | Type | Notes |
|---|---|---|
| role | S | provider, shelter, volunteer |
| name, email, phone | S | from Cognito at sign-up |
| lat, lng | N | fixed pin (provider, shelter) |
| homeLat, homeLng | N | volunteer's optional home area |
| lastLat, lastLng, lastSeenAt | N, N, S | volunteer's last shared position |
| activeClaims | N | CLAIMED + PICKED_UP held (max 2) |
| createdAt | S | ISO time |

### Bundles: stock at a collection point
| Key | |
|---|---|
| PK | `bundleId` (`bdl_<ulid>`) |
| GSI `byProvider` | `providerId` + `createdAt`: provider's stock page |
| GSI `byItem` | `itemKey` + `createdAt`: bundles that match a need |

| Attribute | Type | Notes |
|---|---|---|
| providerId | S | |
| itemType, category, itemKey | S | `itemKey = itemType#category`, e.g. `blanket#adult` |
| total | N | never changes |
| available, reserved, inTransit, delivered, adjusted | N | the five buckets |
| lat, lng | N | copied from provider pin |
| createdAt | S | |

### Needs: a shelter's request
| Key | |
|---|---|
| PK | `needId` (`ned_<ulid>`) |
| GSI `byShelter` | `shelterId` + `createdAt` |
| GSI `byStatus` | `status` + `createdAt`: all OPEN needs, oldest first (board) |
| GSI `byItem` | `itemKey` + `createdAt`: needs that new stock can fill |

| Attribute | Type | Notes |
|---|---|---|
| shelterId, itemType, category, itemKey | S | |
| qtyNeeded | N | what the shelter asked for |
| qtyCommitted | N | claimed + in transit toward this need |
| qtyDelivered | N | arrived |
| qtyOpen | N | `qtyNeeded - qtyCommitted - qtyDelivered`, kept in sync so conditions can use `qtyOpen >= :q` |
| urgency | S | LOW, HIGH, URGENT |
| status | S | OPEN, COVERED, FULFILLED, CANCELLED |
| handoffCode | S | 4 digits; only the owning shelter ever sees it |
| codeAttempts | N | wrong codes; locks at 5 |
| notifiedVolunteerIds | L | who was already pinged |
| lat, lng | N | copied from shelter pin |
| version | N | bumped on every edit |
| createdAt | S | |

### Claims: one trip (bundle -> need, one volunteer)
| Key | |
|---|---|
| PK | `claimId` (`clm_<ulid>`) |
| GSI `byVolunteer` | `volunteerId` + `createdAt`: my claims |
| GSI `byNeed` | `needId` + `createdAt`: claims to shrink when a need is lowered |
| GSI `byBundle` | `bundleId` + `createdAt`: who is coming to collect |
| GSI `byStatus` | `status` + `claimExpiresAt` (N): sweep stale CLAIMED rows |

| Attribute | Type | Notes |
|---|---|---|
| bundleId, needId, volunteerId | S | |
| providerId, shelterId | S | copied in, so notifications need no extra reads |
| qty | N | |
| status | S | CLAIMED, PICKED_UP, DELIVERED, CANCELLED, EXPIRED, RETURNING, RETURNED, NOT_DELIVERED |
| claimExpiresAt | N | epoch ms |
| scheduleName | S | EventBridge Scheduler timer to delete |
| pickedUpAt, deliveredAt | S | |
| parentClaimId | S | set on reroute / return children |
| pendingChange | M | `{dropHere, surplus}` when a need is cut after pickup |
| pickupCode | S | 4 digits the collection point reads to the volunteer at pickup, and again as the return code on a RETURNING trip. Never sent to volunteers or shelters |
| pickupAttempts | N | wrong pickup codes so far; 5 locks it until the collection point makes a new one |
| deliverBy | N | epoch ms, set at pickup (2 h, 5 min in demo mode). After it the trip is overdue and can be reported |
| reportedBy | S | who reported an overdue trip as not delivered |
| createdAt | S | |

### StockMovements: append-only ledger
| Key | |
|---|---|
| PK | `bundleId` |
| SK | `sk` = `<createdAt>#<moveId>` (sorted by time) |

Attributes: `moveId, from (bucket or null), to, qty, claimId, needId, toNeedId, actorId, reason, createdAt`. Never updated or deleted.

### Notifications: the bell
| Key | |
|---|---|
| PK | `userId` |
| SK | `sk` = `<createdAt>#<notifId>` (newest first with ScanIndexForward=false) |
| TTL | `expiresAt` (7 days) |

Attributes: `notifId, type, title, message, claimId, needId, bundleId, read, createdAt`.

### Connections: who is online
| Key | |
|---|---|
| PK | `connectionId` (API Gateway WebSocket) |
| GSI `byUser` | `userId`: all sockets of one user |
| TTL | `expiresAt` (2 h, the API Gateway maximum) |

Attributes: `userId, role, connectedAt`.

## Access patterns

| Need | Table / index | Operation |
|---|---|---|
| My profile | Users | GetItem userId |
| Volunteers near a donor | Users `byRole` = volunteer | Query, filter by haversine in code |
| Provider's stock | Bundles `byProvider` | Query |
| Bundles for a need | Bundles `byItem` | Query + filter available > 0 |
| Board: all open needs | Needs `byStatus` = OPEN | Query (oldest first) |
| Shelter's needs | Needs `byShelter` | Query |
| Needs new stock can fill | Needs `byItem` | Query + filter OPEN |
| My claims | Claims `byVolunteer` | Query |
| Claims of a need (lowering) | Claims `byNeed` | Query |
| Stale claims sweep | Claims `byStatus` = CLAIMED, claimExpiresAt < now | Query |
| Bundle history | StockMovements PK bundleId | Query |
| Bell list | Notifications PK userId | Query, newest first |
| Push to a user | Connections `byUser` | Query |
| Integrity check | Bundles | Scan (demo scale only) |

## Transactions (who touches what)

| Action | Bundles | Needs | Claims | Users | Movements |
|---|---|---|---|---|---|
| addStock | put | | | | put |
| claim | available -> reserved | qtyCommitted +, qtyOpen - | put CLAIMED | activeClaims + | put |
| cancel / expire | reserved -> available | qtyCommitted -, qtyOpen + | -> CANCELLED / EXPIRED | activeClaims - | put |
| pickup (needs the pickup code) | reserved -> inTransit (+ shortfall -> adjusted) | shortfall back to qtyOpen | -> PICKED_UP, sets deliverBy | | put |
| deliver | inTransit -> delivered | qtyCommitted -, qtyDelivered + | -> DELIVERED | activeClaims - | put |
| lower need (unpicked) | reserved -> available | qtyCommitted - | shrink / CANCELLED | | put |
| reroute | (stays inTransit) | old -, new + | shrink + put child | | put |
| return (volunteer enters the return code) | inTransit -> available, back on the board | | -> RETURNED | activeClaims - | put |
| adjust | available -> adjusted | | | | put |
| report not delivered (overdue only) | inTransit -> adjusted | qtyCommitted - (delivery only, request reopens) | -> NOT_DELIVERED | activeClaims -, missedTrips + | put |
