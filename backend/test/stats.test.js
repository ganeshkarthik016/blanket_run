import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStats } from "../src/services/stats.service.js";

const clean = { broken: [], mismatches: [] };

test("impact counts delivered items by type, unique shelters and volunteers, average minutes", () => {
    const stats = computeStats({
        bundles: [{ bundleId: "b1", itemType: "blanket" }, { bundleId: "b2", itemType: "jacket" }],
        claims: [
            { status: "DELIVERED", bundleId: "b1", qty: 10, shelterId: "s1", volunteerId: "v1", pickedUpAt: "2026-12-19T10:00:00Z", deliveredAt: "2026-12-19T10:20:00Z" },
            { status: "DELIVERED", bundleId: "b1", qty: 5, shelterId: "s2", volunteerId: "v1", pickedUpAt: "2026-12-19T11:00:00Z", deliveredAt: "2026-12-19T11:10:00Z" },
            { status: "DELIVERED", bundleId: "b2", qty: 3, shelterId: "s1", volunteerId: "v2", pickedUpAt: "2026-12-19T12:00:00Z", deliveredAt: "2026-12-19T12:30:00Z" },
            { status: "CLAIMED", bundleId: "b1", qty: 99, shelterId: "s3", volunteerId: "v3" },
            { status: "CANCELLED", bundleId: "b2", qty: 99, shelterId: "s3", volunteerId: "v3" },
        ],
        needs: [
            { status: "OPEN", urgency: "URGENT" },
            { status: "OPEN", urgency: "HIGH" },
            { status: "FULFILLED", urgency: "URGENT" },
        ],
        integrity: clean,
    });

    assert.equal(stats.blanketsDelivered, 15);
    assert.equal(stats.jacketsDelivered, 3);
    assert.equal(stats.deliveries, 3);
    assert.equal(stats.sheltersHelped, 2);
    assert.equal(stats.volunteersActive, 2);
    assert.equal(stats.avgDeliveryMin, 20);
    assert.equal(stats.urgentOpen, 1);
    assert.equal(stats.stockMismatches, 0);
});

test("impact is all zero with no deliveries, and counts stock problems", () => {
    const stats = computeStats({ bundles: [], claims: [], needs: [], integrity: { broken: [{}], mismatches: [{}, {}] } });
    assert.equal(stats.deliveries, 0);
    assert.equal(stats.avgDeliveryMin, null);
    assert.equal(stats.stockMismatches, 3);
    assert.ok(!("names" in stats));
});