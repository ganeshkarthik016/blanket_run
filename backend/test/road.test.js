import { test } from "node:test";
import assert from "node:assert/strict";
import { GeoRoutesClient, CalculateRoutesCommand } from "@aws-sdk/client-geo-routes";

process.env.ENABLE_ROAD_ROUTES = "true";
const { roadRoute, roadKm, etaMin } = await import("../src/utils/geo.js");
const { buildSuggestions, buildBoard } = await import("../src/services/board.service.js");
const { Need, Bundle } = await import("../src/models/index.js");
const donor = { lat: 12, lng: 77 };
const shelter = { lat: 12.01, lng: 77 };
const fixed = { cacheable: true };
const response = { Routes: [{ Summary: { Distance: 2450, Duration: 425 } }] };
const mockRoutes = (t, fn) => t.mock.method(GeoRoutesClient.prototype, "send", fn);

test("AWS coordinates, units, concurrent deduplication and directional caching", async t => {
    const send = mockRoutes(t, async () => response);
    const get = () => roadRoute(donor, shelter, fixed);
    const expected = { km: 2.45, minutes: 7 };
    assert.deepEqual(await Promise.all([get(), get()]), [expected, expected]);
    assert.deepEqual(await get(), expected);
    assert.equal(send.mock.callCount(), 1);
    const [command] = send.mock.calls[0].arguments;
    assert.ok(command instanceof CalculateRoutesCommand);
    assert.deepEqual(command.input.Origin, [77, 12]);
    assert.deepEqual(command.input.Destination, [77, 12.01]);
    assert.equal(command.input.Key, undefined);
    await roadRoute(shelter, donor, fixed);
    assert.equal(send.mock.callCount(), 2);
});

test("Errors, missing routes and invalid summaries fall back without poisoning the cache", async t => {
    const a = { lat: 12.02, lng: 77 };
    const results = [null, { Routes: [] }, { Routes: [{ Summary: { Distance: -1, Duration: 60 } }] }, response];
    const send = mockRoutes(t, async () => {
        const value = results.shift();
        if (!value) throw new Error("AccessDenied");
        return value;
    });
    for (let i = 0; i < 3; i++) {
        assert.deepEqual(await roadRoute(a, shelter, fixed), { km: roadKm(a, shelter), minutes: etaMin(a, shelter) });
    }
    assert.equal((await roadRoute(a, shelter, fixed)).km, 2.45);
    assert.equal(send.mock.callCount(), 4);
});

const makeNeed = (lat) => ({
    lat, lng: 77, itemKey: "jacket#adult", qtyOpen: 10, status: "OPEN", urgency: "HIGH",
    createdAt: "2026-12-17", toPublic() { return { ...this }; },
});
const makeBundle = (lat) => ({ lat, lng: 77, itemKey: "jacket#adult", available: 20 });

test("Board shortlists three unique nearest pairs globally and keeps estimates for the rest", async t => {
    const needs = [makeNeed(15), makeNeed(14)];
    const bundles = [13, 14.03, 14.02, 14.01, 14.01].map(makeBundle);
    t.mock.method(Need, "findOpen", async () => needs);
    t.mock.method(Bundle, "findAvailable", async () => bundles);
    const send = mockRoutes(t, async () => response);
    assert.deepEqual((await buildBoard({ role: "provider" })).suggestions, []);
    assert.equal(send.mock.callCount(), 0);
    const { suggestions } = await buildBoard({ role: "volunteer" }, donor);
    assert.equal(suggestions.length, 10);
    assert.deepEqual(send.mock.calls.map(c => c.arguments[0].input.Origin[1]), [14.01, 14.02, 14.03]);
    assert.ok(send.mock.calls.every(c => c.arguments[0].input.Destination[1] === 14));
    const closest = suggestions.filter(s => s.bundle.lat === 14.01 && s.need.lat === 14);
    assert.equal(closest.length, 2);
    for (const s of closest) {
        assert.equal(s.tripKm, 2.5);
        assert.equal(s.etaMin, etaMin(donor, s.bundle) + 7);
    }
    const far = suggestions.find(s => s.bundle.lat === 13 && s.need.lat === 15);
    assert.equal(far.tripKm, +roadKm(far.bundle, far.need).toFixed(1));
    await buildSuggestions(needs, bundles);
    assert.equal(send.mock.callCount(), 3);
});

test("board maxKm keeps only pickups within the volunteer Haversine radius", async t => {
    const needs = [makeNeed(13), makeNeed(12.101)];
    const bundles = [
        { ...makeBundle(12.005), bundleId: "near-pickup" },
        { ...makeBundle(12.1), bundleId: "far-pickup" },
    ];
    t.mock.method(Need, "findOpen", async () => needs);
    t.mock.method(Bundle, "findAvailable", async () => bundles);
    mockRoutes(t, async () => response);

    const board = await buildBoard({ role: "volunteer" }, { ...donor, maxKm: 1 });
    assert.equal(board.suggestions.length, 2);
    assert.ok(board.suggestions.every(({ bundle }) => bundle.bundleId === "near-pickup"));
    assert.equal(board.tooFar, 2);
});

test("A stalled SDK request is aborted and the board still returns", { timeout: 4000 }, async t => {
    let signal;
    mockRoutes(t, (_, options) => {
        signal = options.abortSignal;
        return new Promise(() => {});
    });
    const [s] = await buildSuggestions([makeNeed(18)], [makeBundle(18.1)]);
    assert.ok(signal.aborted);
    assert.equal(s.tripKm, +roadKm(s.bundle, s.need).toFixed(1));
    assert.equal(s.etaMin, etaMin(s.bundle, s.need));
});

test("Previously routed pairs retain road values after falling outside the shortlist", async t => {
    const send = mockRoutes(t, async () => response);
    const needs = [makeNeed(20)];
    const far = makeBundle(20.5);
    await buildSuggestions(needs, [far]);
    const rows = await buildSuggestions(needs, [far, ...[20.01, 20.02, 20.03].map(makeBundle)]);
    assert.equal(rows.find(row => row.bundle === far).tripKm, 2.5);
    assert.equal(send.mock.callCount(), 4);
});

test("A co-located pair does not spend one of the three routing slots", async t => {
    const send = mockRoutes(t, async () => response);
    const rows = await buildSuggestions([makeNeed(21)], [21, 21.01, 21.02, 21.03].map(makeBundle));
    assert.equal(rows[0].tripKm, 0);
    assert.equal(send.mock.callCount(), 3);
});

test("Concurrent board refreshes share calls and retry only the failed route", async t => {
    const send = mockRoutes(t, async command => {
        if (command.input.Origin[1] === 24.01) throw new Error("Throttled");
        return response;
    });
    const get = () => buildSuggestions([makeNeed(24)], [24.01, 24.02, 24.03, 24.04].map(makeBundle));
    const boards = await Promise.all(Array.from({ length: 20 }, get));
    assert.equal(send.mock.callCount(), 3);
    for (const rows of boards) {
        assert.equal(rows.length, 4);
        assert.equal(rows.filter(row => row.tripKm === 2.5).length, 2);
        const failed = rows.find(row => row.bundle.lat === 24.01);
        assert.equal(failed.tripKm, +roadKm(failed.bundle, failed.need).toFixed(1));
    }
    await get();
    assert.equal(send.mock.callCount(), 4);
    assert.equal(send.mock.calls[3].arguments[0].input.Origin[1], 24.01);
});

test("Cache eviction bounds memory and moving points bypass the fixed cache", async t => {
    const send = mockRoutes(t, async () => response);
    const a = makeBundle(35);
    const b = makeNeed(36);
    await roadRoute(a, b, fixed);
    await roadRoute(a, b);
    await roadRoute(a, b);
    assert.equal(send.mock.callCount(), 3);
    for (let i = 1; i <= 256; i++) await roadRoute(makeBundle(35 + i / 1000), b, fixed);
    await roadRoute(a, b, fixed);
    assert.equal(send.mock.callCount(), 260);
});
