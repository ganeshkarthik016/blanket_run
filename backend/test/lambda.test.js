import { test, mock } from "node:test";
import assert from "node:assert/strict";

process.env.IS_LOCAL = "false";
process.env.USER_POOL_ID = "ap-south-1_Example123";
process.env.USER_POOL_CLIENT_ID = "example";
const { handler } = await import("../src/handler.js");
const { ddb } = await import("../src/utils/ddb.js");

async function invoke(path, claims, body) {
    const method = body ? "POST" : "GET";
    const res = await handler({
        version: "2.0", rawPath: path, rawQueryString: "",
        headers: { "content-type": "application/json", "x-dev-user": "fake:provider" },
        requestContext: {
            http: { method, path, sourceIp: "127.0.0.1" },
            authorizer: claims ? { jwt: { claims } } : undefined,
        },
        body: JSON.stringify(body), isBase64Encoded: false,
    }, {});
    return [res.statusCode, JSON.parse(res.body)];
}

test("Lambda health works and dev headers alone cannot authenticate", async () => {
    assert.deepEqual(await invoke("/health"), [200, { status: "ok" }]);
    assert.equal((await invoke("/api/v1/me"))[0], 401);
});

test("Browser preflight succeeds without a token while GET /me stays protected", async () => {
    const path = "/api/v1/me";
    const res = await handler({
        version: "2.0", rawPath: path, rawQueryString: "",
        headers: {
            origin: "https://blanket-run-lkhnqf.amplify.app",
            "access-control-request-method": "GET",
            "access-control-request-headers": "authorization",
        },
        requestContext: { http: { method: "OPTIONS", path, sourceIp: "127.0.0.1" } },
        isBase64Encoded: false,
    }, {});
    assert.equal(res.statusCode, 204);
    assert.match(res.headers["access-control-allow-headers"], /authorization/i);
    assert.equal((await invoke(path))[0], 401);
});

for (const role of ["volunteer", "shelter", "provider"]) {
    test(`GET /me returns the ${role} profile for the authenticated identity`, async t => {
        const sub = "test-" + role;
        t.mock.method(ddb, "send", async command => {
            assert.equal(command.input.Key.userId, sub);
            return { Item: { userId: sub, role } };
        });
        const [status, json] = await invoke("/api/v1/me", { sub, "cognito:groups": [role] });
        assert.equal(status, 200);
        assert.equal(json.data.role, role);
    });
}

test("API Gateway identity determines the DynamoDB profile key", async t => {
    const db = t.mock.method(ddb, "send", async command => ({ Item: command.input.Key }));
    const [status, json] = await invoke("/api/v1/me", { sub: "real", "cognito:groups": "[volunteer]" });
    assert.equal(status, 200);
    assert.equal(json.data.userId, "real");
    assert.equal(db.mock.callCount(), 1);
});

test("Cognito groups control access, including when the body is invalid", async () => {
    const post = groups => invoke("/api/v1/bundles", { sub: "u", "cognito:groups": groups }, { qty: 0 });
    assert.equal((await post("[volunteer]"))[0], 403);
    assert.equal((await post("[provider]"))[0], 400);
});

test("Cedar checks the trip assignment and role before reading the volunteer location", async t => {
    const trip = { claimId: "c", volunteerId: "v", shelterId: "s", providerId: "p", needId: "n", status: "PICKED_UP" };
    const db = t.mock.method(ddb, "send", async ({ input }) => {
        if (input.Key.claimId === "c") {
            assert.equal(input.ConsistentRead, true);
            return { Item: trip };
        }
        if (input.Key.userId === "v") return { Item: { lastLat: 23, lastLng: 80, lastSeenAt: new Date().toISOString() } };
        if (input.Key.needId === "n") return { Item: { lat: 23.1, lng: 80 } };
        throw new Error("Unexpected read");
    });
    const track = (sub, role) => invoke("/api/v1/claims/c/track", { sub, "cognito:groups": [role] });
    for (const [id, role] of [["other", "shelter"], ["s", "provider"], ["v", "shelter"], ["p", "volunteer"]]) {
        const [status, json] = await track(id, role);
        assert.equal(status, 403);
        assert.equal(json.code, "FORBIDDEN");
    }
    assert.equal(db.mock.callCount(), 4);
    for (const [id, role] of [["v", "volunteer"], ["s", "shelter"], ["p", "provider"]]) {
        const [status, json] = await track(id, role);
        assert.equal(status, 200);
        assert.equal(json.data.lat, 23);
    }
    trip.status = "DELIVERED";
    assert.deepEqual((await track("s", "shelter"))[1].data, { claimId: "c", status: "DELIVERED", live: false });
});
