// A fake backend in memory that follows docs/api.md, including the 409 errors.
// Turned on with VITE_USE_MOCKS=true. The signed-in user is the one picked on the login page (auth/session.js).
import * as db from "./data.js";

const BUCKETS = ["available", "reserved", "inTransit", "delivered", "adjusted"];
const URGENCY_RANK = { URGENT: 0, HIGH: 1, LOW: 2 };

class MockError extends Error {
    constructor(status, message, code, errors = []) {
        super(message);
        this.status = status;
        this.code = code;
        this.errors = errors;
    }
}

const nowIso = () => new Date().toISOString();
let counter = 100;
const newId = (prefix) => `${prefix}_${++counter}`;

const km = (a, b) => {
    const toRad = (d) => (d * Math.PI) / 180;
    const h =
        Math.sin(toRad(b.lat - a.lat) / 2) ** 2 +
        Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.4;
};

const toPublic = (need) => {
    // eslint-disable-next-line no-unused-vars
    const { handoffCode, codeAttempts, notifiedVolunteerIds, ...rest } = need;
    return rest;
};

// Same rules as the backend: only the collection point sees a waiting trip's pickup code
const DELIVERY_WINDOW_MS = 5 * 60_000;
const claimView = (claim, role) => {
    // eslint-disable-next-line no-unused-vars
    const { pickupCode, pickupAttempts = 0, ...rest } = claim;
    const overdue = ["PICKED_UP", "RETURNING"].includes(claim.status) && !!claim.deliverBy && claim.deliverBy <= Date.now();
    const shown = { ...rest, overdue };
    if (role === "provider" && ["CLAIMED", "RETURNING"].includes(claim.status) && pickupCode) {
        shown.pickupLocked = pickupAttempts >= 5;
        if (!shown.pickupLocked) shown.pickupCode = pickupCode;
    }
    return shown;
};

const syncNeed = (need) => {
    need.qtyOpen = Math.max(0, need.qtyNeeded - need.qtyCommitted - need.qtyDelivered);
    if (need.status !== "CANCELLED") {
        need.status = need.qtyDelivered >= need.qtyNeeded ? "FULFILLED" : need.qtyOpen <= 0 ? "COVERED" : "OPEN";
    }
    need.updatedAt = nowIso();
};

const move = (bundle, from, to, qty, extra) => {
    if (from) bundle[from] -= qty;
    bundle[to] += qty;
    bundle.updatedAt = nowIso();
    const createdAt = nowIso();
    const moveId = newId("mov");
    db.movements.push({
        bundleId: bundle.bundleId,
        sk: `${createdAt}#${moveId}`,
        moveId,
        from,
        to,
        qty,
        createdAt,
        ...extra,
    });
};

const find = (list, key, id) => {
    const item = list.find((x) => x[key] === id);
    if (!item) throw new MockError(404, "Not found", "NOT_FOUND");
    return item;
};

const mine = (claim, me) => {
    if (claim.volunteerId !== me.userId) throw new MockError(403, "Not your claim", "FORBIDDEN");
};

const needsStatus = (claim, status) => {
    if (claim.status !== status) throw new MockError(409, `Claim is ${claim.status}`, "CLAIM_NOT_ACTIVE");
};

const routes = [
    ["GET", "/me", ({ me }) => find(db.users, "userId", me.userId)],
    [
        "POST",
        "/demo/race",
        ({ body }) => {
            const { stock = 30, volunteers = 20, qty = 5 } = body;
            let left = stock;
            const order = Array.from({ length: volunteers }, (_, i) => i).sort(() => Math.random() - 0.5);
            const attempts = Array(volunteers);
            for (const i of order) {
                const won = left >= qty;
                if (won) left -= qty;
                attempts[i] = { volunteerId: `demo_vol_${i + 1}`, won, code: won ? undefined : "STOCK_SHORT", retries: 0, ms: 40 + Math.round(Math.random() * 200) };
            }
            const won = attempts.filter((a) => a.won).length;
            return {
                stock, volunteers, qtyEach: qty, requested: volunteers * qty, won,
                expectedWinners: Math.min(Math.floor(stock / qty), volunteers),
                rejected: volunteers - won, rejectedBy: volunteers - won ? { STOCK_SHORT: volunteers - won } : {},
                reserved: stock - left, leftOnShelf: left, oversold: 0, claimRows: won, retries: 0, tookMs: 312,
                checks: { nothingOversold: true, bucketsAddUp: true, claimsMatchReserved: true, needMatchesReserved: true, onlyExpectedErrors: true },
                allStockClaimed: true, balanced: true, cleanedUp: true, attempts,
            };
        },
    ],
    [
        "GET",
        "/stats",
        () => {
            const delivered = db.claims.filter((c) => c.status === "DELIVERED");
            const typeOf = (c) => db.bundles.find((b) => b.bundleId === c.bundleId)?.itemType;
            const sum = (type) => delivered.filter((c) => typeOf(c) === type).reduce((n, c) => n + c.qty, 0);
            return {
                blanketsDelivered: sum("blanket"),
                jacketsDelivered: sum("jacket"),
                deliveries: delivered.length,
                sheltersHelped: new Set(delivered.map((c) => c.shelterId)).size,
                volunteersActive: new Set(delivered.map((c) => c.volunteerId)).size,
                avgDeliveryMin: delivered.length ? 18 : null,
                urgentOpen: db.needs.filter((n) => n.status === "OPEN" && n.urgency === "URGENT").length,
                stockMismatches: 0,
                updatedAt: new Date().toISOString(),
            };
        },
    ],
    [
        "GET",
        "/places",
        () =>
            db.users
                .filter((u) => u.role !== "volunteer")
                .map(({ userId, role, name, lat, lng }) => ({ userId, role, name, lat, lng })),
    ],
    [
        "PATCH",
        "/me",
        ({ me, body }) => Object.assign(find(db.users, "userId", me.userId), body, { updatedAt: nowIso() }),
    ],
    [
        "POST",
        "/me/location",
        ({ me, body }) => {
            const user = find(db.users, "userId", me.userId);
            if (me.role !== "volunteer") throw new MockError(403, "Only volunteer can do this", "FORBIDDEN");
            if (!db.claims.some((claim) => claim.volunteerId === me.userId && claim.status === "PICKED_UP")) {
                throw new MockError(409, "Location updates require an active picked-up delivery", "LOCATION_NOT_ACTIVE");
            }
            Object.assign(user, { lastLat: body.lat, lastLng: body.lng, lastSeenAt: nowIso() });
            return { lat: user.lastLat, lng: user.lastLng, at: user.lastSeenAt };
        },
    ],

    [
        "GET",
        "/board",
        ({ me, query }) => {
            const open = db.needs.filter((n) => n.status === "OPEN");
            const free = db.bundles.filter((b) => b.available > 0);
            const at = query.lat ? { lat: Number(query.lat), lng: Number(query.lng) } : null;
            const suggestions =
                me.role !== "volunteer"
                    ? []
                    : open
                          .flatMap((need) =>
                              free
                                  .filter((b) => b.itemKey === need.itemKey)
                                  .map((bundle) => ({
                                      bundle,
                                      need: toPublic(need),
                                      maxQty: Math.min(bundle.available, need.qtyOpen),
                                      tripKm: +km(bundle, need).toFixed(1),
                                      toDonorKm: at ? +km(at, bundle).toFixed(1) : null,
                                      etaMin: Math.round((km(at || bundle, need) / 20) * 60),
                                  })),
                          )
                          .sort(
                              (a, b) =>
                                  URGENCY_RANK[a.need.urgency] - URGENCY_RANK[b.need.urgency] ||
                                  a.need.createdAt.localeCompare(b.need.createdAt) ||
                                  a.tripKm + (a.toDonorKm ?? 0) - (b.tripKm + (b.toDonorKm ?? 0)),
                          );
            const maxKm = Number(query.maxKm) || 0;
            const reach = maxKm
                ? suggestions.filter((x) => x.tripKm <= maxKm && (x.toDonorKm === null || x.toDonorKm <= maxKm))
                : suggestions;
            return { needs: open.map(toPublic), bundles: free, suggestions: reach, tooFar: suggestions.length - reach.length };
        },
    ],
    [
        "GET",
        "/integrity",
        () => {
            const totals = Object.fromEntries(
                ["total", ...BUCKETS].map((k) => [k, db.bundles.reduce((s, b) => s + b[k], 0)]),
            );
            const broken = db.bundles.filter((b) => BUCKETS.reduce((s, k) => s + b[k], 0) !== b.total);
            return { ok: broken.length === 0, bundles: db.bundles.length, broken, mismatches: [], totals };
        },
    ],

    ["GET", "/bundles/:id/claims", ({ params }) => db.claims.filter((c) => c.bundleId === params.id).reverse().map((c) => claimView(c, "provider"))],
    ["GET", "/bundles/mine", ({ me }) => db.bundles.filter((b) => b.providerId === me.userId).reverse()],
    [
        "POST",
        "/bundles",
        ({ me, body }) => {
            const provider = find(db.users, "userId", me.userId);
            const bundle = {
                bundleId: newId("bdl"),
                providerId: me.userId,
                itemType: body.itemType,
                category: body.category,
                itemKey: `${body.itemType}#${body.category}`,
                total: body.qty,
                available: 0,
                reserved: 0,
                inTransit: 0,
                delivered: 0,
                adjusted: 0,
                lat: provider.lat,
                lng: provider.lng,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            };
            db.bundles.push(bundle);
            move(bundle, undefined, "available", body.qty, { actorId: me.userId, reason: "donation" });
            return bundle;
        },
    ],
    [
        "POST",
        "/bundles/:id/adjust",
        ({ me, params, body }) => {
            const bundle = find(db.bundles, "bundleId", params.id);
            if (bundle.available < body.qty)
                throw new MockError(409, `Only ${bundle.available} on the shelf`, "STOCK_SHORT", [
                    { availableNow: bundle.available },
                ]);
            move(bundle, "available", "adjusted", body.qty, { actorId: me.userId, reason: "adjust" });
            return bundle;
        },
    ],
    [
        "GET",
        "/bundles/:id/history",
        ({ params }) => ({
            bundle: find(db.bundles, "bundleId", params.id),
            movements: db.movements.filter((m) => m.bundleId === params.id),
        }),
    ],

    ["GET", "/needs/:id/claims", ({ params }) => db.claims.filter((c) => c.needId === params.id).reverse().map((c) => claimView(c, "shelter"))],
    ["GET", "/needs/mine", ({ me }) => db.needs.filter((n) => n.shelterId === me.userId)
        .map(n => ({ ...n, codeLocked: n.codeAttempts >= 5 })).reverse()],
    ["POST", "/needs/:id/reset-code", ({ me, params }) => {
        const need = find(db.needs, "needId", params.id);
        if (need.shelterId !== me.userId) throw new MockError(404, "Need not found", "NOT_FOUND");
        if (need.codeAttempts < 5 || !["OPEN", "COVERED"].includes(need.status)) {
            throw new MockError(409, "Check current code", "CODE_CHANGED");
        }
        need.handoffCode = String((Number(need.handoffCode) + 1) % 10000).padStart(4, "0");
        need.codeAttempts = 0;
        return { handoffCode: need.handoffCode };
    }],
    [
        "POST",
        "/needs",
        ({ me, body }) => {
            const shelter = find(db.users, "userId", me.userId);
            const need = {
                needId: newId("ned"),
                shelterId: me.userId,
                itemType: body.itemType,
                category: body.category,
                itemKey: `${body.itemType}#${body.category}`,
                qtyNeeded: body.qty,
                qtyCommitted: 0,
                qtyDelivered: 0,
                qtyOpen: body.qty,
                urgency: body.urgency,
                status: "OPEN",
                handoffCode: String(1000 + (counter % 9000)),
                codeAttempts: 0,
                notifiedVolunteerIds: [],
                lat: shelter.lat,
                lng: shelter.lng,
                version: 1,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            };
            db.needs.push(need);
            return need;
        },
    ],
    [
        "PATCH",
        "/needs/:id",
        ({ params, body }) => {
            const need = find(db.needs, "needId", params.id);
            if (body.urgency) need.urgency = body.urgency;
            if (body.qty !== undefined) {
                need.qtyNeeded = body.qty;
                const surplus = need.qtyCommitted + need.qtyDelivered - body.qty;
                const onRoad = db.claims.find((c) => c.needId === need.needId && c.status === "PICKED_UP");
                if (surplus > 0 && onRoad) {
                    const extra = Math.min(surplus, onRoad.qty);
                    const next = db.needs.find(
                        (n) =>
                            n.needId !== need.needId &&
                            n.itemKey === need.itemKey &&
                            n.status === "OPEN" &&
                            n.qtyOpen >= extra,
                    );
                    onRoad.pendingChange = {
                        dropHere: onRoad.qty - extra,
                        surplus: extra,
                        suggestedNeedId: next?.needId,
                    };
                }
            }
            need.version += 1;
            syncNeed(need);
            return need;
        },
    ],
    [
        "DELETE",
        "/needs/:id",
        ({ params }) => {
            const need = find(db.needs, "needId", params.id);
            need.status = "CANCELLED";
            syncNeed(need);
            return need;
        },
    ],

    [
        "GET",
        "/claims/mine",
        ({ me }) =>
            db.claims
                .filter((c) => c.volunteerId === me.userId)
                .reverse()
                .map((c) => {
                    const bundle = db.bundles.find((b) => b.bundleId === c.bundleId);
                    return { ...claimView(c, "volunteer"), itemType: bundle?.itemType, category: bundle?.category };
                }),
    ],
    [
        "POST",
        "/claims",
        ({ me, body }) => {
            const bundle = find(db.bundles, "bundleId", body.bundleId);
            const need = find(db.needs, "needId", body.needId);
            const volunteer = find(db.users, "userId", me.userId);
            if (bundle.available < body.qty)
                throw new MockError(409, `Only ${bundle.available} left`, "STOCK_SHORT", [
                    { availableNow: bundle.available },
                ]);
            if (need.status !== "OPEN" || need.qtyOpen < body.qty)
                throw new MockError(409, "This shelter is covered", "NEED_FULL", [{ roomNow: need.qtyOpen }]);
            if (volunteer.activeClaims >= 2) throw new MockError(409, "Finish an active pickup first", "CLAIM_LIMIT");

            const claim = {
                claimId: newId("clm"),
                bundleId: bundle.bundleId,
                needId: need.needId,
                volunteerId: me.userId,
                providerId: bundle.providerId,
                shelterId: need.shelterId,
                qty: body.qty,
                status: "CLAIMED",
                claimExpiresAt: Date.now() + 2 * 60_000,
                pickupCode: String(1000 + Math.floor(Math.random() * 9000)),
                pickupAttempts: 0,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            };
            db.claims.push(claim);
            move(bundle, "available", "reserved", body.qty, {
                claimId: claim.claimId,
                needId: need.needId,
                actorId: me.userId,
                reason: "claim",
            });
            need.qtyCommitted += body.qty;
            syncNeed(need);
            volunteer.activeClaims += 1;
            return claimView(claim, "volunteer");
        },
    ],
    [
        "POST",
        "/claims/:id/cancel",
        ({ me, params }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            needsStatus(claim, "CLAIMED");
            const need = find(db.needs, "needId", claim.needId);
            move(find(db.bundles, "bundleId", claim.bundleId), "reserved", "available", claim.qty, {
                claimId: claim.claimId,
                actorId: me.userId,
                reason: "cancel",
            });
            need.qtyCommitted -= claim.qty;
            syncNeed(need);
            find(db.users, "userId", me.userId).activeClaims -= 1;
            return Object.assign(claim, { status: "CANCELLED", updatedAt: nowIso() });
        },
    ],
    [
        "POST",
        "/claims/:id/pickup",
        ({ me, params, body }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            needsStatus(claim, "CLAIMED");
            if (!body.code) throw new MockError(400, "Enter the code from the collection point", "PICKUP_CODE_NEEDED");
            if (claim.pickupAttempts >= 5) throw new MockError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
            if (body.code !== claim.pickupCode) {
                claim.pickupAttempts += 1;
                if (claim.pickupAttempts >= 5) throw new MockError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
                throw new MockError(409, "Wrong code", "WRONG_CODE", [{ attemptsLeft: 5 - claim.pickupAttempts }]);
            }
            const bundle = find(db.bundles, "bundleId", claim.bundleId);
            const short = claim.qty - body.counted;
            move(bundle, "reserved", "inTransit", body.counted, {
                claimId: claim.claimId,
                actorId: me.userId,
                reason: "pickup",
            });
            if (short > 0) {
                move(bundle, "reserved", "adjusted", short, {
                    claimId: claim.claimId,
                    actorId: me.userId,
                    reason: "count at pickup",
                });
                const need = find(db.needs, "needId", claim.needId);
                need.qtyCommitted -= short;
                syncNeed(need);
            }
            Object.assign(claim, {
                qty: body.counted,
                status: "PICKED_UP",
                pickedUpAt: nowIso(),
                deliverBy: Date.now() + DELIVERY_WINDOW_MS,
                updatedAt: nowIso(),
            });
            return claimView(claim, "volunteer");
        },
    ],
    [
        "POST",
        "/claims/:id/deliver",
        ({ me, params, body }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            needsStatus(claim, "PICKED_UP");
            const need = find(db.needs, "needId", claim.needId);
            if (need.codeAttempts >= 5) throw new MockError(409, "Ask the shelter to confirm", "CODE_LOCKED");
            if (body.code !== need.handoffCode) {
                need.codeAttempts += 1;
                if (need.codeAttempts >= 5) throw new MockError(409, "Ask for a new code", "CODE_LOCKED");
                throw new MockError(409, "Wrong code", "WRONG_CODE", [{ attemptsLeft: 5 - need.codeAttempts }]);
            }
            move(find(db.bundles, "bundleId", claim.bundleId), "inTransit", "delivered", claim.qty, {
                claimId: claim.claimId,
                needId: need.needId,
                actorId: me.userId,
                reason: "deliver",
            });
            need.qtyCommitted -= claim.qty;
            need.qtyDelivered += claim.qty;
            syncNeed(need);
            find(db.users, "userId", me.userId).activeClaims -= 1;
            return Object.assign(claim, { status: "DELIVERED", deliveredAt: nowIso(), updatedAt: nowIso() });
        },
    ],
    [
        "POST",
        "/claims/:id/resolve",
        ({ me, params, body }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            const surplus = claim.pendingChange?.surplus;
            if (!surplus) throw new MockError(409, "Nothing to resolve", "CLAIM_NOT_ACTIVE");
            const oldNeed = find(db.needs, "needId", claim.needId);
            const child = {
                ...claim,
                claimId: newId("clm"),
                parentClaimId: claim.claimId,
                deliverBy: Date.now() + DELIVERY_WINDOW_MS,
                qty: surplus,
                pendingChange: null,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            };

            if (body.choice === "reroute") {
                const target = find(db.needs, "needId", body.targetNeedId);
                if (target.status !== "OPEN" || target.qtyOpen < surplus)
                    throw new MockError(409, "That shelter filled up", "NEED_FULL", [{ roomNow: target.qtyOpen }]);
                Object.assign(child, { needId: target.needId, shelterId: target.shelterId });
                target.qtyCommitted += surplus;
                syncNeed(target);
            } else {
                Object.assign(child, { status: "RETURNING", pickupCode: String(1000 + Math.floor(Math.random() * 9000)), pickupAttempts: 0 });
            }
            oldNeed.qtyCommitted -= surplus;
            syncNeed(oldNeed);
            db.claims.push(child);
            Object.assign(claim, { qty: claim.qty - surplus, pendingChange: null, updatedAt: nowIso() });
            return { claim: claimView(claim, "volunteer"), child: claimView(child, "volunteer") };
        },
    ],
    [
        "GET",
        "/claims/:id/reroute-options",
        ({ me, params }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            const oldNeed = find(db.needs, "needId", claim.needId);
            const here = find(db.users, "userId", oldNeed.shelterId);
            const surplus = claim.pendingChange?.surplus || 0;
            return db.needs
                .filter((n) => n.needId !== oldNeed.needId && n.status === "OPEN" && n.itemType === oldNeed.itemType && n.category === oldNeed.category && n.qtyOpen >= surplus)
                .map((n) => {
                    const shelter = find(db.users, "userId", n.shelterId);
                    return { needId: n.needId, shelterId: n.shelterId, qtyOpen: n.qtyOpen, urgency: n.urgency, km: Math.round(km(here, shelter) * 10) / 10 };
                })
                .sort((a, b) => a.km - b.km)
                .slice(0, 3);
        },
    ],
    [
        "POST",
        "/claims/:id/return",
        ({ me, params, body }) => {
            const claim = find(db.claims, "claimId", params.id);
            mine(claim, me);
            needsStatus(claim, "RETURNING");
            if (claim.pickupAttempts >= 5) throw new MockError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
            if (body.code !== claim.pickupCode) {
                claim.pickupAttempts += 1;
                throw new MockError(409, "Wrong code", "WRONG_CODE", [{ attemptsLeft: 5 - claim.pickupAttempts }]);
            }
            move(find(db.bundles, "bundleId", claim.bundleId), "inTransit", "available", claim.qty, {
                claimId: claim.claimId,
                actorId: me.userId,
                reason: "return",
            });
            find(db.users, "userId", claim.volunteerId).activeClaims -= 1;
            Object.assign(claim, { status: "RETURNED", updatedAt: nowIso() });
            return claimView(claim, "volunteer");
        },
    ],
    [
        "POST",
        "/claims/:id/confirm-return",
        ({ me, params }) => {
            const claim = find(db.claims, "claimId", params.id);
            needsStatus(claim, "RETURNING");
            move(find(db.bundles, "bundleId", claim.bundleId), "inTransit", "available", claim.qty, {
                claimId: claim.claimId,
                actorId: me.userId,
                reason: "return",
            });
            find(db.users, "userId", claim.volunteerId).activeClaims -= 1;
            return Object.assign(claim, { status: "RETURNED", updatedAt: nowIso() });
        },
    ],
    [
        "POST",
        "/claims/:id/reset-pickup-code",
        ({ me, params }) => {
            const claim = find(db.claims, "claimId", params.id);
            if (claim.providerId !== me.userId) throw new MockError(403, "Not your claim", "FORBIDDEN");
            if (claim.status !== "RETURNING") needsStatus(claim, "CLAIMED");
            if (claim.pickupAttempts < 5) throw new MockError(409, "Refresh the trip before resetting its code", "PICKUP_CODE_CHANGED");
            claim.pickupCode = String((Number(claim.pickupCode) + 1) % 10000).padStart(4, "0");
            claim.pickupAttempts = 0;
            return { claimId: claim.claimId, pickupCode: claim.pickupCode };
        },
    ],
    [
        "POST",
        "/claims/:id/not-delivered",
        ({ me, params }) => {
            const claim = find(db.claims, "claimId", params.id);
            const owner = me.role === "shelter" ? claim.shelterId : claim.providerId;
            if (owner !== me.userId) throw new MockError(403, "Not your trip", "FORBIDDEN");
            const toShelter = claim.status === "PICKED_UP";
            if (!toShelter && !(claim.status === "RETURNING" && me.role === "provider")) needsStatus(claim, "PICKED_UP");
            if (!claimView(claim).overdue) throw new MockError(409, "This trip is not overdue yet", "NOT_OVERDUE");
            move(find(db.bundles, "bundleId", claim.bundleId), "inTransit", "adjusted", claim.qty, {
                claimId: claim.claimId,
                actorId: me.userId,
                reason: "not delivered",
            });
            if (toShelter) {
                const need = find(db.needs, "needId", claim.needId);
                need.qtyCommitted -= claim.qty;
                syncNeed(need);
            }
            find(db.users, "userId", claim.volunteerId).activeClaims -= 1;
            Object.assign(claim, { status: "NOT_DELIVERED", pendingChange: null, updatedAt: nowIso() });
            return claimView(claim, me.role);
        },
    ],
    [
        "GET",
        "/claims/:id/track",
        ({ params }) => {
            const claim = find(db.claims, "claimId", params.id);
            if (claim.status !== "PICKED_UP") return { claimId: claim.claimId, status: claim.status, live: false };
            const volunteer = find(db.users, "userId", claim.volunteerId);
            const need = find(db.needs, "needId", claim.needId);
            const at = { lat: volunteer.lastLat, lng: volunteer.lastLng };
            const distance = km(at, need);
            return {
                claimId: claim.claimId,
                status: claim.status,
                live: true,
                ...at,
                lastSeenAt: volunteer.lastSeenAt,
                kmToShelter: +distance.toFixed(1),
                etaMin: Math.round((distance / 20) * 60),
            };
        },
    ],

    [
        "GET",
        "/notifications",
        ({ me, query }) =>
            db.notifications.filter((n) => n.userId === me.userId && (!query.unread || !n.read)).reverse(),
    ],
    [
        "POST",
        "/notifications/read",
        ({ me, body }) => {
            const list = db.notifications.filter(
                (n) => n.userId === me.userId && (body.all || (body.ids || body.sks).includes(body.ids ? n.notifId : n.sk)),
            );
            list.forEach((n) => (n.read = true));
            return { marked: list.length };
        },
    ],
];

const match = (method, path) => {
    for (const [routeMethod, pattern, handler] of routes) {
        if (routeMethod !== method) continue;
        const names = [];
        const regex = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, name) => (names.push(name), "([^/]+)")) + "$");
        const found = path.match(regex);
        if (found) return { handler, params: Object.fromEntries(names.map((name, i) => [name, found[i + 1]])) };
    }
    return null;
};

// axios adapter: answers every request from the in-memory data, after a short delay
// getDevUser() is read on every request, so switching user in the app works without a reload
export const mockAdapter = (getDevUser) => async (config) => {
    await new Promise((resolve) => setTimeout(resolve, 250));

    const [userId, role] = (getDevUser() || "vol_1:volunteer").split(":");
    const method = config.method.toUpperCase();
    const path = config.url.split("?")[0];
    const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data || {};
    const respond = (status, data) => ({ data, status, statusText: String(status), headers: {}, config });

    const route = match(method, path);
    if (!route) {
        return Promise.reject({
            config,
            response: respond(404, {
                success: false,
                message: `No mock for ${method} ${path}`,
                code: "NOT_FOUND",
                errors: [],
            }),
        });
    }

    try {
        const data = route.handler({ me: { userId, role }, params: route.params, query: config.params || {}, body });
        const status = method === "POST" && ["/bundles", "/needs", "/claims"].includes(path) ? 201 : 200;
        return respond(status, {
            statusCode: status,
            data: structuredClone(data),
            message: "Success (mock)",
            success: true,
        });
    } catch (error) {
        if (!(error instanceof MockError)) throw error;
        return Promise.reject({
            config,
            response: respond(error.status, {
                success: false,
                message: error.message,
                code: error.code,
                errors: error.errors,
            }),
        });
    }
};