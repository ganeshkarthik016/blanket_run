import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { CreateTableCommand, DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

// Never take the endpoint or table names from the developer's AWS environment.
Object.assign(process.env, {
    IS_LOCAL: "true", ENABLE_WEATHER: "false", DDB_ENDPOINT: "http://127.0.0.1:18072",
    TABLE_PREFIX: "brtest-" + crypto.randomUUID(), MAIL_TRANSPORT: "log",
    WS_ENDPOINT: "", USER_POOL_ID: "", USER_POOL_CLIENT_ID: "",
});
const { app } = await import("../src/app.js");
const { ddb } = await import("../src/utils/ddb.js");
const { allModels, User, Claim, Need, Notification } = await import("../src/models/index.js");
const tables = [];
let server;
const p = "p:provider", v = "v:volunteer", s = "s:shelter";
const point = { lat: 12.97, lng: 77.59 };
before(async () => {
    for (const model of allModels) {
        await ddb.send(new CreateTableCommand(model.tableDefinition()));
        tables.push(model.tableName);
    }
    for (const identity of [p, v, s]) {
        const [userId, role] = identity.split(":");
        await User.create({ userId, role, name: role, email: userId + "@example.test", ...point });
    }
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(async () => {
    server?.close();
    for (const TableName of tables) await ddb.send(new DeleteTableCommand({ TableName }));
    ddb.destroy();
});
// The collection point reads this to the volunteer; tests take it from the database
const codeFor = async (claimId) => (await Claim.findById(claimId)).pickupCode;
async function api(role, method, path, body, status = 200) {
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/v1" + path, {
        method, headers: { "Content-Type": "application/json", "x-dev-user": role },
        body: JSON.stringify(body),
    });
    const json = await res.json();
    assert.equal(res.status, status, path + " " + JSON.stringify(json));
    return json.success ? json.data : json;
}

test("Donation, matching, ledger, notifications and trip privacy", async () => {
    assert.equal((await api(v, "GET", "/me")).userId, "v");
    assert.equal((await api(v, "PATCH", "/me", { name: "Sam" })).name, "Sam");
    // Nearby alerts require a recent shared position. Seed this historical
    // fixture directly; the live-location API now correctly requires a pickup.
    await User.saveLocation("v", point.lat, point.lng);
    const stock = { itemType: "jacket", category: "adult", qty: 20 };
    const bell = "/notifications?unread=1";
    const { bundleId, available } = await api(p, "POST", "/bundles", stock, 201);
    assert.equal(available, 20);
    // Stock creation has no alert target until a matching open need exists.
    assert.deepEqual(await api(v, "GET", bell), []);
    assert.equal((await api(p, "GET", "/bundles/mine"))[0].bundleId, bundleId);
    const history = "/bundles/" + bundleId + "/history";
    assert.equal((await api(p, "GET", history)).movements[0].qty, 20);
    await api("other:provider", "GET", history, undefined, 404);
    const { needId, handoffCode } = await api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    assert.match(handoffCode, /^\d{4}$/);
    assert.equal((await api(s, "GET", "/needs/mine"))[0].handoffCode, handoffCode);
    const [pickupAlert] = await api(v, "GET", bell);
    assert.ok(pickupAlert);
    assert.equal(pickupAlert.type, "NEW_PICKUP");
    assert.equal(pickupAlert.needId, needId);
    assert.equal(pickupAlert.bundleId, bundleId);
    const board = await api(v, "GET", "/board?lat=12.97&lng=77.59");
    assert.equal(board.suggestions[0].maxQty, 20);
    assert.equal(JSON.stringify(board).includes("handoffCode"), false);
    const balance = await api(p, "GET", "/integrity");
    assert.equal(balance.ok, true);
    assert.equal(balance.totals.available, 20);
    assert.equal((await api(s, "POST", "/notifications/read", { ids: [pickupAlert.notifId] })).marked, 0);
    assert.equal((await api(v, "POST", "/notifications/read", { ids: [pickupAlert.notifId] })).marked, 1);
    assert.deepEqual(await api(v, "GET", bell), []);

    // A fixture isolates tracking from the team's unfinished pickup transaction.
    const { claimId } = await Claim.create({ bundleId, needId, volunteerId: "v",
        shelterId: "s", providerId: "p", qty: 10, status: "PICKED_UP" });
    await api(v, "POST", "/me/location", point);
    assert.equal((await api(v, "GET", "/claims/mine"))[0].claimId, claimId);
    const trip = "/claims/" + claimId + "/track";
    for (const actor of [p, s, v]) assert.equal((await api(actor, "GET", trip)).live, true);
    await api("other:shelter", "GET", trip, undefined, 403);
    await api("s:provider", "GET", trip, undefined, 403);
});

test("Missing profiles return 404 for both edits and location", async () => {
    await api("missing:volunteer", "PATCH", "/me", { name: "Sam" }, 404);
    await api("missing:volunteer", "POST", "/me/location", point, 404);
});

test("Mark all reaches beyond 50, is repeatable and leaves other inboxes alone", async () => {
    const note = { type: "NEW_PICKUP", title: "Pickup", message: "Ready" };
    for (let i = 0; i < 51; i++) await Notification.create({ userId: "p", ...note });
    await Notification.create({ userId: "s", ...note });
    const path = "/notifications/read";
    const bell = "/notifications?unread=true";
    assert.equal((await api(p, "GET", bell)).length, 50);
    assert.equal((await api(p, "POST", path, { all: true })).marked, 51);
    assert.equal((await api(p, "POST", path, { all: true })).marked, 0);
    assert.equal((await api(s, "GET", bell)).length, 1);
    await api(p, "GET", "/notifications?unread=yes", undefined, 400);
});

test("Pickup alerts are unique per volunteer and need in both creation orders", async () => {
    const { Need } = await import("../src/models/need.model.js");
    const { pingNearbyVolunteers } = await import("../src/services/notify.service.js");
    const stock = { itemType: "blanket", category: "kids", qty: 5 };
    const postNeed = () => api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    const alerts = async (needId, id) =>
        (await Notification.findForUser(id)).filter(row => row.type === "NEW_PICKUP" && row.needId === needId);

    await User.saveLocation("v", point.lat, point.lng);
    const first = await postNeed();
    const bundle = await api(p, "POST", "/bundles", stock, 201);
    await api(p, "POST", "/bundles", stock, 201);
    assert.equal((await alerts(first.needId, "v")).length, 1);
    assert.deepEqual((await Need.findById(first.needId)).notifiedVolunteerIds, ["v"]);

    const second = await postNeed();
    assert.equal((await alerts(second.needId, "v")).length, 1);
    await User.create({ userId: "v2", role: "volunteer", name: "Other", email: "v2@example.test", ...point });
    await User.saveLocation("v2", point.lat, point.lng);
    const ping = () => pingNearbyVolunteers(bundle, { type: "NEW_PICKUP", title: "Pickup", message: "Ready" }, second);
    assert.deepEqual((await Promise.all([ping(), ping()])).flat(), ["v2"]);
    assert.deepEqual(await ping(), []);
    assert.equal((await alerts(second.needId, "v2")).length, 1);
    assert.equal((await alerts(second.needId, "v")).length, 1);
    assert.deepEqual((await Need.findById(second.needId)).notifiedVolunteerIds.sort(), ["v", "v2"]);
});

test("Only pickup participants receive volunteer locations during transit", async t => {
    const volunteer = "vol_1:volunteer";
    for (const identity of [volunteer, "shel_1:shelter", "prov_1:provider"]) {
        const [userId, role] = identity.split(":");
        await User.create({ userId, role, name: role, email: userId + "@example.test", ...point });
    }
    const stock = { itemType: "blanket", category: "adult", qty: 2 };
    const { bundleId } = await api("prov_1:provider", "POST", "/bundles", stock, 201);
    const { needId, handoffCode } = await api("shel_1:shelter", "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    const { claimId } = await api(volunteer, "POST", "/claims", { bundleId, needId, qty: 2 }, 201);
    const log = t.mock.method(console, "log");
    const updates = () => log.mock.calls.map(c => c.arguments)
        .filter(([target, data]) => target.startsWith("[ws:local]") && JSON.parse(data).type === "location")
        .map(([target, data]) => [target, JSON.parse(data)]);
    const send = () => api(volunteer, "POST", "/me/location", point);
    assert.equal((await api(volunteer, "POST", "/me/location", point, 409)).code, "LOCATION_NOT_ACTIVE");
    await api("shel_1:shelter", "POST", "/me/location", point, 403);
    await api(volunteer, "POST", "/me/location", { ...point, userId: "shel_1" }, 400);
    assert.deepEqual(updates(), []);
    await api(volunteer, "POST", "/claims/" + claimId + "/pickup", { counted: 2, code: await codeFor(claimId) });
    const location = await send();
    assert.ok(location.at);
    const event = { type: "location", claimId };
    assert.deepEqual(updates(), [["[ws:local] -> shel_1", event], ["[ws:local] -> prov_1", event]]);
    await api(volunteer, "POST", "/claims/" + claimId + "/deliver", { code: handoffCode });
    const lastSeenAt = (await User.findById("vol_1")).lastSeenAt;
    assert.equal((await api(volunteer, "POST", "/me/location", point, 409)).code, "LOCATION_NOT_ACTIVE");
    assert.equal((await User.findById("vol_1")).lastSeenAt, lastSeenAt);
    assert.equal(updates().length, 2);
});

test("Location continues for remaining picked-up claims and stops after the last one", async t => {
    const volunteer = "multi_vol:volunteer";
    for (const identity of [volunteer, "multi_s1:shelter", "multi_p1:provider", "multi_s2:shelter", "multi_p2:provider"]) {
        const [userId, role] = identity.split(":");
        await User.create({ userId, role, name: role, email: userId + "@example.test", ...point });
    }
    const claims = [];
    for (const [i, pair] of [[1, ["multi_s1", "multi_p1"]], [2, ["multi_s2", "multi_p2"]]]) {
        claims.push(await Claim.create({
            bundleId: `multi_b${i}`, needId: `multi_n${i}`, volunteerId: "multi_vol",
            shelterId: pair[0], providerId: pair[1], qty: 1, status: "PICKED_UP",
        }));
    }
    const log = t.mock.method(console, "log");
    const updates = () => log.mock.calls.map(c => c.arguments)
        .filter(([target, data]) => target.startsWith("[ws:local]") && JSON.parse(data).type === "location");
    const send = () => api(volunteer, "POST", "/me/location", point);

    await send();
    assert.equal(updates().length, 4);
    await Claim.findByIdAndUpdate(claims[0].claimId, { status: "DELIVERED" });
    await send();
    assert.equal(updates().length, 6);
    assert.ok(updates().slice(4).every(([, data]) => JSON.parse(data).claimId === claims[1].claimId));

    await Claim.findByIdAndUpdate(claims[1].claimId, { status: "DELIVERED" });
    assert.equal((await api(volunteer, "POST", "/me/location", point, 409)).code, "LOCATION_NOT_ACTIVE");
    assert.equal(updates().length, 6);
});

test("A final pickup completed after lookup cannot commit a location update", async t => {
    const userId = "race_vol";
    const previous = { lat: 10, lng: 20, at: "2020-01-01T00:00:00.000Z" };
    await User.create({ userId, role: "volunteer", name: "Race", email: "race@example.test", lastLat: previous.lat,
        lastLng: previous.lng, lastSeenAt: previous.at });
    const claim = await Claim.create({ bundleId: "race_bundle", needId: "race_need", volunteerId: userId,
        shelterId: "s", providerId: "p", qty: 1, status: "PICKED_UP" });

    const realFind = Claim.find.bind(Claim);
    let lookupCount = 0;
    t.mock.method(Claim, "find", async (query, options) => {
        if (query.volunteerId === userId && query.status === "PICKED_UP" && lookupCount++ === 0) return [claim];
        return realFind(query, options);
    });

    const realSend = ddb.send.bind(ddb);
    let completedBetweenLookupAndCommit = false;
    t.mock.method(ddb, "send", async (command, ...args) => {
        if (command instanceof TransactWriteCommand && !completedBetweenLookupAndCommit) {
            completedBetweenLookupAndCommit = true;
            await realSend(new UpdateCommand({
                TableName: Claim.tableName,
                Key: { claimId: claim.claimId },
                UpdateExpression: "SET #status = :delivered",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: { ":delivered": "DELIVERED" },
            }));
        }
        return realSend(command, ...args);
    });

    const { saveLocation } = await import("../src/services/location.service.js");
    await assert.rejects(saveLocation(userId, 12.97, 77.59), error => error.code === "LOCATION_NOT_ACTIVE");
    const after = await User.findById(userId);
    assert.deepEqual([after.lastLat, after.lastLng, after.lastSeenAt], [previous.lat, previous.lng, previous.at]);
});

test("Nearby volunteer selection ignores stale and missing timestamps", async () => {
    const freshId = "near_fresh";
    const staleId = "near_stale";
    const missingId = "near_missing";
    await User.create({ userId: freshId, role: "volunteer", name: "Fresh", email: "fresh@example.test",
        lastLat: point.lat, lastLng: point.lng, lastSeenAt: new Date().toISOString() });
    await User.create({ userId: staleId, role: "volunteer", name: "Stale", email: "stale@example.test",
        lastLat: point.lat, lastLng: point.lng, lastSeenAt: new Date(Date.now() - 61_000).toISOString() });
    await User.create({ userId: missingId, role: "volunteer", name: "Missing", email: "missing@example.test",
        lastLat: point.lat, lastLng: point.lng });

    const { findNearby } = await import("../src/services/location.service.js");
    const ids = (await findNearby(point, 5)).map(({ userId: id }) => id);
    assert.ok(ids.includes(freshId));
    assert.ok(!ids.includes(staleId));
    assert.ok(!ids.includes(missingId));
});

test("Nearby volunteer selection uses the home area when there is no fresh live position", async () => {
    await User.create({ userId: "home_only", role: "volunteer", name: "Home", email: "home@example.test",
        homeLat: point.lat + 0.01, homeLng: point.lng });
    await User.create({ userId: "home_far", role: "volunteer", name: "Far home", email: "farhome@example.test",
        homeLat: point.lat + 1, homeLng: point.lng });
    await User.create({ userId: "stale_with_home", role: "volunteer", name: "Stale+home", email: "stalehome@example.test",
        lastLat: point.lat + 1, lastLng: point.lng, lastSeenAt: new Date(Date.now() - 61_000).toISOString(),
        homeLat: point.lat, homeLng: point.lng });
    await User.create({ userId: "home_wide", role: "volunteer", name: "Wide", email: "wide@example.test",
        homeLat: point.lat + 0.1, homeLng: point.lng, travelKm: 20 });

    const { findNearby } = await import("../src/services/location.service.js");
    const ids = (await findNearby(point, 5)).map(({ userId: id }) => id);
    assert.ok(ids.includes("home_only"), "home area 1 km away");
    assert.ok(!ids.includes("home_far"), "home area 111 km away");
    assert.ok(ids.includes("stale_with_home"), "stale live spot ignored, home area used");
    assert.ok(ids.includes("home_wide"), "11 km away but chose 20 km");
});

test("Trip tracking is live only for a valid recent location timestamp", async () => {
    const userId = "track_fresh_vol";
    await User.create({ userId, role: "volunteer", name: "Tracker", email: "tracker@example.test",
        lastLat: point.lat, lastLng: point.lng });
    const { needId } = await Need.create({ shelterId: "track_shelter", itemType: "jacket", category: "adult",
        qtyNeeded: 1, lat: point.lat + 0.1, lng: point.lng + 0.1 });
    const { claimId } = await Claim.create({ bundleId: "track_bundle", needId, volunteerId: userId,
        shelterId: "track_shelter", providerId: "track_provider", qty: 1, status: "PICKED_UP" });
    const track = () => api(userId + ":volunteer", "GET", "/claims/" + claimId + "/track");

    await User.findByIdAndUpdate(userId, { lastSeenAt: new Date().toISOString() });
    assert.equal((await track()).live, true);

    await User.findByIdAndUpdate(userId, { lastSeenAt: new Date(Date.now() - 61_000).toISOString() });
    assert.equal((await track()).live, false);

    await User.findByIdAndUpdate(userId, { lastSeenAt: new Date(Date.now() + 1_000).toISOString() });
    assert.equal((await track()).live, false);

    await User.findByIdAndUpdate(userId, { lastSeenAt: "not-a-timestamp" });
    assert.equal((await track()).live, false);

    await ddb.send(new UpdateCommand({
        TableName: User.tableName,
        Key: { userId },
        UpdateExpression: "REMOVE #lastSeenAt",
        ExpressionAttributeNames: { "#lastSeenAt": "lastSeenAt" },
    }));
    assert.equal((await track()).live, false);
});

test("New organizations pin their locations before posting, missed timers release inventory once", async () => {
    const { handler } = await import("../src/functions/expireClaim.js");
    const stock = { itemType: "blanket", category: "adult", qty: 3 };
    for (const [role, path, body] of [["provider", "/bundles", stock], ["shelter", "/needs", { ...stock, urgency: "HIGH" }]]) {
        const userId = "new_" + role;
        const actor = userId + ":" + role;
        await User.create({ userId, role, name: role, email: userId + "@example.test" });
        assert.equal((await api(actor, "POST", path, body, 400)).code, "NO_PIN");
        await api(actor, "PATCH", "/me", point);
        await api(actor, "POST", path, body, 201);
    }
    const provider = "new_provider:provider";
    const [{ bundleId }] = await api(provider, "GET", "/bundles/mine");
    const [{ needId }] = await api("new_shelter:shelter", "GET", "/needs/mine");
    const { claimId } = await api(v, "POST", "/claims", { bundleId, needId, qty: 2 }, 201);
    await Claim.findByIdAndUpdate(claimId, { claimExpiresAt: Date.now() - 1000 });
    await api(v, "POST", "/claims/" + claimId + "/pickup", { counted: 2 }, 409);
    await handler({ sweep: true });
    assert.equal((await Claim.findById(claimId)).status, "EXPIRED");
    await handler({ claimId });
    const [bundle] = await api(provider, "GET", "/bundles/mine");
    assert.equal(bundle.reserved, 0);
    assert.equal(bundle.available, 3);
    assert.equal((await User.findById("v")).activeClaims, 0);
});
test("Only the owning shelter can replace a locked code and complete the same trip", async () => {
    const stock = { itemType: "jacket", category: "kids", qty: 1 };
    const { bundleId } = await api(p, "POST", "/bundles", stock, 201);
    const { needId, handoffCode } = await api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    const { claimId } = await api(v, "POST", "/claims", { bundleId, needId, qty: 1 }, 201);
    const trip = "/claims/" + claimId;
    await api(v, "POST", trip + "/pickup", { counted: 1, code: await codeFor(claimId) });
    const reset = "/needs/" + needId + "/reset-code";
    await api(s, "POST", reset, {}, 409);
    const wrong = handoffCode === "0000" ? "0001" : "0000";
    for (let i = 1; i <= 5; i++) {
        const error = await api(v, "POST", trip + "/deliver", { code: wrong }, 409);
        assert.equal(error.code, i === 5 ? "CODE_LOCKED" : "WRONG_CODE");
    }
    const mine = async () => (await api(s, "GET", "/needs/mine")).find(n => n.needId === needId);
    assert.equal((await mine()).codeLocked, true);
    await api(v, "POST", trip + "/deliver", { code: handoffCode }, 409);
    await api(v, "POST", reset, {}, 403);
    await api("other:shelter", "POST", reset, {}, 404);
    const { handoffCode: code } = await api(s, "POST", reset, {});
    assert.match(code, /^\d{4}$/);
    assert.notEqual(code, handoffCode);
    assert.equal((await mine()).codeLocked, false);
    await api(s, "POST", reset, {}, 409);
    await api(v, "POST", trip + "/deliver", { code: handoffCode }, 409);
    assert.equal((await api(v, "POST", trip + "/deliver", { code })).status, "DELIVERED");
    assert.equal((await mine()).qtyDelivered, 1);
});

test("An idle volunteer receives one pickup alert at their saved home area without sharing live GPS", async () => {
    const userId = "idle_alert";
    await User.create({ userId, role: "volunteer", name: "Idle", email: "idle@example.test" });
    const actor = userId + ":volunteer";
    await api(actor, "PATCH", "/me", { homeLat: point.lat, homeLng: point.lng, travelKm: 5 });
    const stock = { itemType: "blanket", category: "adult", qty: 3 };
    const { needId } = await api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    await api(p, "POST", "/bundles", stock, 201);
    await api(p, "POST", "/bundles", stock, 201);
    const alerts = await api(actor, "GET", "/notifications?unread=1");
    assert.equal(alerts.filter(row => row.type === "NEW_PICKUP" && row.needId === needId).length, 1);
    assert.equal((await api(actor, "GET", "/me")).lastSeenAt, undefined);
});

test("The volunteer needs the collection point's pickup code, and only that collection point can replace a locked one", async () => {
    const stock = { itemType: "jacket", category: "adult", qty: 2 };
    const { bundleId } = await api(p, "POST", "/bundles", stock, 201);
    const { needId, handoffCode } = await api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    const created = await api(v, "POST", "/claims", { bundleId, needId, qty: 2 }, 201);
    assert.equal(created.pickupCode, undefined);
    const trip = "/claims/" + created.claimId;
    const atProvider = async () => (await api(p, "GET", "/bundles/" + bundleId + "/claims")).find(c => c.claimId === created.claimId);
    const code = (await atProvider()).pickupCode;
    assert.match(code, /^\d{4}$/);
    assert.ok((await api(v, "GET", "/claims/mine")).every(c => c.pickupCode === undefined));
    assert.ok((await api(s, "GET", "/needs/" + needId + "/claims")).every(c => c.pickupCode === undefined));

    assert.equal((await api(v, "POST", trip + "/pickup", { counted: 2 }, 400)).code, "PICKUP_CODE_NEEDED");
    assert.equal((await api(p, "POST", trip + "/reset-pickup-code", {}, 409)).code, "PICKUP_CODE_CHANGED");
    const wrong = code === "0000" ? "0001" : "0000";
    for (let i = 1; i <= 5; i++) {
        const error = await api(v, "POST", trip + "/pickup", { counted: 2, code: wrong }, 409);
        assert.equal(error.code, i === 5 ? "PICKUP_CODE_LOCKED" : "WRONG_CODE");
    }
    assert.equal((await api(v, "POST", trip + "/pickup", { counted: 2, code }, 409)).code, "PICKUP_CODE_LOCKED");
    const locked = await atProvider();
    assert.equal(locked.pickupLocked, true);
    assert.equal(locked.pickupCode, undefined);

    await User.create({ userId: "p2", role: "provider", name: "other", email: "p2@example.test", ...point });
    assert.equal((await api("p2:provider", "POST", trip + "/reset-pickup-code", {}, 403)).code, "FORBIDDEN");
    await api(s, "POST", trip + "/reset-pickup-code", {}, 403);
    await api(v, "POST", trip + "/reset-pickup-code", {}, 403);
    const { pickupCode } = await api(p, "POST", trip + "/reset-pickup-code", {});
    assert.notEqual(pickupCode, code);
    assert.equal((await api(p, "POST", trip + "/reset-pickup-code", {}, 409)).code, "PICKUP_CODE_CHANGED");
    assert.equal((await atProvider()).pickupCode, pickupCode);

    const picked = await api(v, "POST", trip + "/pickup", { counted: 2, code: pickupCode });
    assert.equal(picked.status, "PICKED_UP");
    assert.equal(picked.pickupCode, undefined);
    assert.ok(picked.deliverBy > Date.now());
    assert.equal(picked.overdue, false);
    assert.equal((await atProvider()).pickupCode, undefined);
    assert.equal((await api(v, "POST", trip + "/deliver", { code: handoffCode })).status, "DELIVERED");
});

async function tripOnTheRoad(qty = 2) {
    const stock = { itemType: "blanket", category: "kids", qty };
    const { bundleId } = await api(p, "POST", "/bundles", stock, 201);
    const need = await api(s, "POST", "/needs", { ...stock, urgency: "URGENT" }, 201);
    const { claimId } = await api(v, "POST", "/claims", { bundleId, needId: need.needId, qty }, 201);
    await api(v, "POST", "/claims/" + claimId + "/pickup", { counted: qty, code: await codeFor(claimId) });
    return { bundleId, need, claimId, trip: "/claims/" + claimId };
}
// Earlier tests write fixtures straight to the tables, so only this test's bundles and needs are checked
const integrityOk = async (...ids) => {
    const { broken, mismatches } = await api(v, "GET", "/integrity");
    const mine = [...broken, ...mismatches].filter(m => ids.includes(m.bundleId) || ids.includes(m.needId));
    assert.deepEqual(mine, []);
};

test("An overdue trip that never arrived is written off, the shelter's request reopens and the volunteer is freed", async () => {
    const active = (await User.findById("v")).activeClaims;
    const { bundleId, need, claimId, trip } = await tripOnTheRoad(2);
    const before = (await User.findById("v")).missedTrips || 0;
    assert.equal((await api(s, "POST", trip + "/not-delivered", {}, 409)).code, "NOT_OVERDUE");

    await Claim.findByIdAndUpdate(claimId, { deliverBy: Date.now() - 1000 });
    assert.equal((await api(v, "GET", "/claims/mine")).find(c => c.claimId === claimId).overdue, true);
    assert.equal((await api(s, "GET", "/needs/" + need.needId + "/claims")).find(c => c.claimId === claimId).overdue, true);
    await api(v, "POST", trip + "/not-delivered", {}, 403);
    await User.create({ userId: "s2", role: "shelter", name: "other", email: "s2@example.test", ...point });
    assert.equal((await api("s2:shelter", "POST", trip + "/not-delivered", {}, 403)).code, "FORBIDDEN");

    const reported = await api(s, "POST", trip + "/not-delivered", {});
    assert.equal(reported.status, "NOT_DELIVERED");
    assert.equal((await api(s, "POST", trip + "/not-delivered", {}, 409)).code, "CLAIM_NOT_ACTIVE");
    assert.equal((await api(v, "POST", trip + "/deliver", { code: need.handoffCode }, 409)).code, "CLAIM_NOT_ACTIVE");

    const [bundle] = (await api(p, "GET", "/bundles/mine")).filter(b => b.bundleId === bundleId);
    assert.equal(bundle.inTransit, 0);
    assert.equal(bundle.adjusted, 2);
    const reopened = (await api(s, "GET", "/needs/mine")).find(n => n.needId === need.needId);
    assert.equal(reopened.status, "OPEN");
    assert.equal(reopened.qtyCommitted, 0);
    assert.equal(reopened.qtyOpen, 2);
    const volunteer = await User.findById("v");
    assert.equal(volunteer.activeClaims, active);
    assert.equal(volunteer.missedTrips, before + 1);
    const { movements } = await api(p, "GET", "/bundles/" + bundleId + "/history");
    assert.ok(movements.some(m => m.reason === "not delivered" && m.from === "inTransit" && m.to === "adjusted" && m.qty === 2));
    await integrityOk(bundleId, need.needId);
});

test("A late delivery still counts until someone reports it, and a report racing a delivery leaves exactly one result", async () => {
    const active = (await User.findById("v")).activeClaims;
    const late = await tripOnTheRoad(1);
    await Claim.findByIdAndUpdate(late.claimId, { deliverBy: Date.now() - 1000 });
    assert.equal((await api(v, "POST", late.trip + "/deliver", { code: late.need.handoffCode })).status, "DELIVERED");
    assert.equal((await api(p, "POST", late.trip + "/not-delivered", {}, 409)).code, "CLAIM_NOT_ACTIVE");

    const race = await tripOnTheRoad(1);
    await Claim.findByIdAndUpdate(race.claimId, { deliverBy: Date.now() - 1000 });
    const results = await Promise.allSettled([
        api(v, "POST", race.trip + "/deliver", { code: race.need.handoffCode }),
        api(p, "POST", race.trip + "/not-delivered", {}),
    ]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.ok(["DELIVERED", "NOT_DELIVERED"].includes((await Claim.findById(race.claimId)).status));
    assert.equal((await User.findById("v")).activeClaims, active);
    await integrityOk(late.bundleId, late.need.needId, race.bundleId, race.need.needId);
});

test("When a shelter needs fewer mid-route, the volunteer sees the nearest other requests, and a return ends with the collection point's code", async () => {
    const stock = { itemType: "jacket", category: "kids", qty: 4 };
    const { bundleId } = await api(p, "POST", "/bundles", stock, 201);
    const { needId, handoffCode } = await api(s, "POST", "/needs", { ...stock, urgency: "HIGH" }, 201);
    await User.create({ userId: "s3", role: "shelter", name: "near", email: "s3@example.test", lat: 12.975, lng: 77.595 });
    const other = await api("s3:shelter", "POST", "/needs", { ...stock, qty: 6, urgency: "URGENT" }, 201);
    const { claimId } = await api(v, "POST", "/claims", { bundleId, needId, qty: 4 }, 201);
    const trip = "/claims/" + claimId;
    await api(v, "POST", trip + "/pickup", { counted: 4, code: await codeFor(claimId) });
    const before = (await api(p, "GET", "/bundles/mine")).find(b => b.bundleId === bundleId).available;

    await api(s, "PATCH", "/needs/" + needId, { qty: 1 });
    const options = await api(v, "GET", trip + "/reroute-options?lat=12.97&lng=77.59");
    assert.ok(options.some(o => o.needId === other.needId && o.qtyOpen >= 3 && typeof o.km === "number"));
    assert.ok(options.every(o => o.needId !== needId));
    await api(s, "GET", trip + "/reroute-options", undefined, 403);

    const { child } = await api(v, "POST", trip + "/resolve", { choice: "return" });
    assert.equal(child.status, "RETURNING");
    assert.equal(child.pickupCode, undefined);
    const back = "/claims/" + child.claimId;
    const atProvider = (await api(p, "GET", "/bundles/" + bundleId + "/claims")).find(c => c.claimId === child.claimId);
    assert.match(atProvider.pickupCode, /^\d{4}$/);
    assert.ok((await api(v, "GET", "/claims/mine")).every(c => c.pickupCode === undefined));

    const wrong = atProvider.pickupCode === "0000" ? "0001" : "0000";
    assert.equal((await api(v, "POST", back + "/return", { code: wrong }, 409)).code, "WRONG_CODE");
    const returned = await api(v, "POST", back + "/return", { code: atProvider.pickupCode });
    assert.equal(returned.status, "RETURNED");
    assert.equal((await api(v, "POST", back + "/return", { code: atProvider.pickupCode }, 409)).code, "CLAIM_NOT_ACTIVE");
    const bundle = (await api(p, "GET", "/bundles/mine")).find(b => b.bundleId === bundleId);
    assert.equal(bundle.available, before + 3);
    assert.equal(bundle.inTransit, 1);

    assert.equal((await api(v, "POST", trip + "/deliver", { code: handoffCode })).status, "DELIVERED");
    await integrityOk(bundleId, needId, other.needId);
});
