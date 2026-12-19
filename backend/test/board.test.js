import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSuggestions, withinPickupReach } from "../src/services/board.service.js";
import { haversineKm } from "../src/utils/geo.js";
import { Bundle, Need } from "../src/models/index.js";

const bundle = async (bundleId, itemType, total, lat, lng) => {
    const doc = new Bundle({ bundleId, providerId: "p", itemType, category: "adult", total, lat, lng });
    return doc.validate();
};

const need = async (needId, qtyNeeded, urgency, createdAt) => {
    const doc = new Need({ needId, shelterId: "s", itemType: "blanket", category: "adult", qtyNeeded, urgency, createdAt, lat: 23.18, lng: 79.95 });
    return doc.validate();
};

test("haversine: about 111 km per degree of latitude", () => {
    assert.ok(Math.abs(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111.2) < 0.5);
});

test("maxKm uses Haversine distance to the pickup and ignores pickup-to-shelter distance", () => {
    const origin = { lat: 12, lng: 77 };
    const nearbyPickup = { bundle: { lat: 12.01, lng: 77 }, need: { lat: 13, lng: 77 }, tripKm: 100 };
    const farPickup = { bundle: { lat: 12.1, lng: 77 }, need: { lat: 12.001, lng: 77 }, tripKm: 1 };

    assert.equal(withinPickupReach(nearbyPickup, 2, origin), true);
    assert.equal(withinPickupReach(farPickup, 5, origin), false);
    assert.equal(withinPickupReach(farPickup, 5, null), true);
});

test("matches the same item only and suggests min(available, open)", async () => {
    const empty = await bundle("b3", "blanket", 5, 23.17, 79.94);
    empty.available = 0;

    const suggestions = await buildSuggestions(
        [await need("n1", 20, "LOW", "2026-12-17T10:00:00Z")],
        [await bundle("b1", "blanket", 30, 23.17, 79.94), await bundle("b2", "jacket", 50, 23.17, 79.94), empty]
    );

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].bundle.bundleId, "b1");
    assert.equal(suggestions[0].maxQty, 20);
    assert.equal(suggestions[0].need.handoffCode, undefined);
});

test("ranks by urgency, then need age, then distance", async () => {
    const needs = [
        await need("old-low", 5, "LOW", "2026-12-17T08:00:00Z"),
        await need("new-urgent", 5, "URGENT", "2026-12-17T11:00:00Z"),
        await need("old-urgent", 5, "URGENT", "2026-12-17T09:00:00Z"),
    ];
    const near = await bundle("near", "blanket", 10, 23.181, 79.951);
    const far = await bundle("far", "blanket", 10, 23.3, 80.1);

    const order = (await buildSuggestions(needs, [far, near])).map((s) => `${s.need.needId}/${s.bundle.bundleId}`);

    assert.deepEqual(order, [
        "old-urgent/near",
        "old-urgent/far",
        "new-urgent/near",
        "new-urgent/far",
        "old-low/near",
        "old-low/far",
    ]);
});

test("Cold boosts one level without changing the reported urgency; a failed forecast leaves it alone", async () => {
    const cold = await need("cold", 2, "LOW", "2026-01-01");
    const normal = await need("normal", 2, "HIGH", "2026-01-02");
    normal.shelterId = "other";
    const stock = await bundle("stock", "blanket", 5, 23.18, 79.95);
    const board = forecast => buildSuggestions([cold, normal], [stock], null, forecast);
    const rows = await board(async n => n === cold ? 7 : 20);
    assert.equal(rows[0].need.needId, "cold");
    assert.equal(rows[0].need.urgency, "LOW");
    assert.equal(rows[0].priorityRank, rows[1].priorityRank);
    assert.equal(rows[0].priorityReason, "Falls to 7°C tonight");
    const fallback = await board(async () => { throw new Error("offline"); });
    assert.equal(fallback[0].need.needId, "normal");
    assert.match(fallback[0].priorityReason, /HIGH/);
});
