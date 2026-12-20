import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { apiError } from "../src/utils/apiError.js";

// Run the actual Express stack, replacing only its service and database boundaries.
process.env.IS_LOCAL = "true";
const calls = [];
let conflict;
function stub(path, names) {
    const namedExports = {};
    for (const name of names.split(" ")) {
        namedExports[name] = async (...args) => {
            calls.push([name, ...args]);
            if (conflict && name === "claim") throw new apiError(409, "Conflict", conflict, [{ available: 2 }]);
            return { ok: true };
        };
    }
    mock.module(path, { namedExports });
}
stub("../src/services/stock.service.js", "claim cancelClaim pickup deliver resolveChange confirmReturn addStock adjustStock createNeed changeNeed resetHandoff resetPickupCode reportNotDelivered rerouteOptions returnWithCode");
stub("../src/services/location.service.js", "saveLocation trackTrip");
stub("../src/services/board.service.js", "buildBoard checkIntegrity");

const { app } = await import("../src/app.js");
const { ddb } = await import("../src/utils/ddb.js");
const { Notification } = await import("../src/models/notification.model.js");
const { Bundle } = await import("../src/models/bundle.model.js");
const { StockMovement } = await import("../src/models/stockMovement.model.js");
const { Claim } = await import("../src/models/claim.model.js");
const { Need } = await import("../src/models/need.model.js");
const { User } = await import("../src/models/user.model.js");
mock.method(ddb, "send", () => assert.fail("Unexpected database request"));
let server;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(() => server.close());

async function request(method, path, role, body, status = 200) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/v1" + path, {
        method,
        headers: { "Content-Type": "application/json", ...(role && { "x-dev-user": "u:" + role }) },
        body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.equal(json.success, status < 400);
    return json;
}

const v = "volunteer", p = "provider", s = "shelter";
const stock = { itemType: "jacket", category: "adult", qty: 20 };
const need = { ...stock, urgency: "HIGH" };
const claim = { bundleId: "b", needId: "n", qty: 5 };
for (const [method, path, role, body, expected, status] of [
    ["POST", "/bundles", p, stock, ["addStock", "u", stock], 201],
    ["POST", "/bundles/b/adjust", p, { qty: 1, reason: "wet" }, ["adjustStock", "u", "b", 1, "wet"]],
    ["POST", "/needs/n/reset-code", s, {}, ["resetHandoff", "u", "n"]],
    ["POST", "/needs", s, need, ["createNeed", "u", need], 201],
    ["PATCH", "/needs/n", s, { qty: 10 }, ["changeNeed", "u", "n", { qty: 10, urgency: undefined }]],
    ["DELETE", "/needs/n", s, undefined, ["changeNeed", "u", "n", { qty: 0, cancel: true }]],
    ["POST", "/claims", v, claim, ["claim", "u", "b", "n", 5], 201],
    ["POST", "/claims/c/cancel", v, {}, ["cancelClaim", "u", "c"]],
    ["POST", "/claims/c/pickup", v, { counted: 4, code: "0042" }, ["pickup", "u", "c", 4, "0042"]],
    ["POST", "/claims/c/reset-pickup-code", p, {}, ["resetPickupCode", "u", "c"]],
    ["GET", "/claims/c/reroute-options?lat=12.9&lng=77.5", v, undefined, ["rerouteOptions", "u", "c", { lat: 12.9, lng: 77.5 }]],
    ["GET", "/claims/c/reroute-options", v, undefined, ["rerouteOptions", "u", "c", null]],
    ["POST", "/claims/c/return", v, { code: "0042" }, ["returnWithCode", "u", "c", "0042"]],
    ["POST", "/claims/c/not-delivered", s, {}, ["reportNotDelivered", "u", "shelter", "c"]],
    ["POST", "/claims/c/not-delivered", p, {}, ["reportNotDelivered", "u", "provider", "c"]],
    ["POST", "/claims/c/deliver", v, { code: "0123" }, ["deliver", "u", "c", "0123"]],
    ["POST", "/claims/c/resolve", v, { choice: "reroute", targetNeedId: "z" }, ["resolveChange", "u", "c", "reroute", "z"]],
    ["POST", "/claims/c/resolve", v, { choice: "return" }, ["resolveChange", "u", "c", "return", undefined]],
    ["POST", "/claims/c/confirm-return", p, {}, ["confirmReturn", "u", "c"]],
    ["GET", "/claims/c/track", s, undefined, ["trackTrip", "u", "c", "shelter"]],
    ["POST", "/me/location", v, { lat: 12, lng: 77 }, ["saveLocation", "u", 12, 77]],
    ["GET", "/board?lat=12&lng=77", v, undefined, ["buildBoard", { userId: "u", role: v, email: "u@dev.local", name: "u" }, { lat: 12, lng: 77 }]],
    ["GET", "/integrity", p, undefined, ["checkIntegrity"]],
]) {
    test(method + " " + path + " " + (body?.choice || ""), async () => {
        calls.length = 0;
        const json = await request(method, path, role, body, status);
        assert.deepEqual(calls, [expected]);
        assert.deepEqual(json.data, { ok: true });
    });
}

for (const [method, path, role, body, model, action, args] of [
    ["GET", "/me", v, undefined, User, "findById", ["u"]],
    ["PATCH", "/me", v, { name: "Sam" }, User, "findByIdAndUpdate", ["u", { name: "Sam" }]],
    ["GET", "/notifications?unread=1", v, undefined, Notification, "findForUser", ["u", true]],
    ["GET", "/claims/mine", v, undefined, Claim, "find", [{ volunteerId: "u" }, { sort: "desc" }]],
    ["GET", "/needs/mine", s, undefined, Need, "find", [{ shelterId: "u" }, { sort: "desc" }]],
    ["GET", "/bundles/mine", p, undefined, Bundle, "find", [{ providerId: "u" }, { sort: "desc" }]],
]) {
    test(method + " " + path, async t => {
        const fn = t.mock.method(model, action, async () => []);
        await request(method, path, role, body);
        assert.deepEqual(fn.mock.calls.map(c => c.arguments), [args]);
    });
}

test("Only the owning provider sees history", async t => {
    let providerId = "other";
    t.mock.method(Bundle, "findById", async () => ({ providerId }));
    const find = t.mock.method(StockMovement, "find", async () => []);
    await request("GET", "/bundles/b/history", p, undefined, 404);
    assert.equal(find.mock.callCount(), 0);
    providerId = "u";
    await request("GET", "/bundles/b/history", p);
    assert.deepEqual(find.mock.calls[0].arguments, [{ bundleId: "b" }]);
});

test("Notifications accept IDs, legacy keys and all unread beyond 50", async t => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ notifId: "n" + i, sk: "k" + i }));
    const find = t.mock.method(Notification, "find", async () => rows);
    const mark = t.mock.method(Notification, "markRead", async () => {});
    for (const body of [{ ids: ["n1", "n1", "unknown"] }, { sks: ["k1"] }, { all: true }]) {
        const json = await request("POST", "/notifications/read", v, body);
        assert.deepEqual(find.mock.calls.at(-1).arguments, [{ userId: "u", read: false }]);
        assert.equal(json.data.marked, body.all ? 51 : 1);
        assert.deepEqual(mark.mock.calls.at(-1).arguments, ["u", body.all ? "k50" : "k1"]);
    }
    assert.equal(mark.mock.callCount(), 53);
});

test("Auth and validation failures stop before services", async () => {
    calls.length = 0;
    await request("GET", "/board", null, undefined, 401);
    await request("POST", "/claims", p, claim, 403);
    await request("POST", "/claims/c/confirm-return", v, {}, 403);
    await request("POST", "/claims/c/reset-pickup-code", v, {}, 403);
    await request("POST", "/claims/c/reset-pickup-code", s, {}, 403);
    await request("POST", "/claims/c/not-delivered", v, {}, 403);
    await request("GET", "/claims/c/reroute-options", s, undefined, 403);
    await request("POST", "/claims/c/return", p, { code: "0042" }, 403);
    await request("POST", "/claims/c/return", v, { code: "42" }, 400);
    await request("POST", "/claims/c/pickup", v, { counted: 1, code: "12" }, 400);
    await request("POST", "/claims", v, { ...claim, qty: 0 }, 400);
    await request("POST", "/claims", v, { ...claim, volunteerId: "other" }, 400);
    await request("POST", "/claims/c/resolve", v, { choice: "reroute" }, 400);
    await request("PATCH", "/me", v, {}, 400);
    await request("POST", "/notifications/read", v, { ids: [], all: true }, 400);
    assert.deepEqual(calls, []);
});

for (const code of ["STOCK_SHORT", "NEED_FULL", "CLAIM_LIMIT"]) {
    test("Stock conflicts preserve 409 details for " + code, async () => {
        conflict = code;
        try {
            const json = await request("POST", "/claims", v, claim, 409);
            assert.equal(json.code, code);
            assert.deepEqual(json.errors, [{ available: 2 }]);
        } finally {
            conflict = undefined;
        }
    });
}
test("Reject malformed JSON and ambiguous inputs before service calls", async () => {
    calls.length = 0;
    for (const query of ["lat=12", "lat=91&lng=0", "lat=&lng=1", "lat=2&lng=-181", "lat=1&lat=2&lng=3"]) {
        await request("GET", "/board?" + query, v, undefined, 400);
    }
    await request("PATCH", "/me", v, {name:"   "}, 400);
    await request("POST", "/claims", v, {...claim, needId:"   "}, 400);
    await request("POST", "/claims/c/resolve", v, {choice:"return",targetNeedId:"n"}, 400);
    await request("POST", "/claims/c/resolve", v, {choice:"reroute",targetNeedId:" "}, 400);
    await request("POST", "/claims/c/pickup", v, {counted:1.5}, 400);
    await request("POST", "/claims/c/deliver", v, {code:1234}, 400);
    await request("POST", "/bundles/b/adjust", p, {qty:2, reason:"   "}, 400);
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/v1/claims", {
        method:"POST", headers:{"Content-Type":"application/json","x-dev-user":"u:volunteer"}, body:"{"
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "BAD_REQUEST");
    assert.deepEqual(calls, []);
});

test("Only the collection point sees a trip's pickup code", async t => {
    const trip = () => new Claim({ claimId: "c", bundleId: "b", needId: "n", volunteerId: "u", providerId: "u", shelterId: "u", qty: 2, pickupCode: "4321", pickupAttempts: 0 });
    t.mock.method(Claim, "find", async () => [trip()]);
    t.mock.method(Bundle, "findById", async () => ({ bundleId: "b", providerId: "u", itemType: "blanket", category: "adult" }));
    t.mock.method(Need, "findById", async () => ({ needId: "n", shelterId: "u" }));
    const [mine] = (await request("GET", "/claims/mine", v)).data;
    assert.equal(mine.pickupCode, undefined);
    assert.equal(mine.pickupAttempts, undefined);
    const [atShelter] = (await request("GET", "/needs/n/claims", s)).data;
    assert.equal(atShelter.pickupCode, undefined);
    const [atProvider] = (await request("GET", "/bundles/b/claims", p)).data;
    assert.equal(atProvider.pickupCode, "4321");
    assert.equal(atProvider.pickupLocked, false);
});
