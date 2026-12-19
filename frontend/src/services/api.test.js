import { beforeEach, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ fetchAuthSession: vi.fn() }));
vi.mock("aws-amplify/auth", () => session);
vi.mock("../conf/conf.js", () => ({ default: { apiURL: "https://api.test/api/v1", useMocks: false, userPoolId: "pool" } }));

const { default: api } = await import("./api.js");
const { statsService } = await import("./index.js");

let seen;
beforeEach(() => {
    seen = null;
    session.fetchAuthSession.mockReset();
    api.defaults.adapter = async (config) => {
        seen = config;
        return { data: { data: "ok" }, status: 200, statusText: "OK", headers: {}, config };
    };
});

it("loads the public Impact numbers when nobody is signed in", async () => {
    session.fetchAuthSession.mockResolvedValue({ tokens: undefined });
    expect(await statsService.get()).toBe("ok");
    expect(seen.url).toBe("/stats");
    expect(seen.headers.Authorization).toBeUndefined();
});

it("still refuses signed-out calls to private routes", async () => {
    session.fetchAuthSession.mockResolvedValue({ tokens: undefined });
    await expect(api.get("/me")).rejects.toMatchObject({ api: { code: "NETWORK" } });
    expect(seen).toBeNull();
});
