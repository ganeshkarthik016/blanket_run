// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

const socket = vi.hoisted(() => ({ online: true, subscribe: vi.fn(() => () => {}) }));
vi.mock("../context/SocketContext.jsx", () => ({ useSocket: () => socket }));

import { useLive } from "./useLive.js";

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};

beforeEach(() => {
    socket.online = true;
    socket.subscribe.mockClear();
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

it("refreshes periodically even while the WebSocket is online and clears its interval", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce([{ status: "PICKED_UP" }]).mockResolvedValue([{ status: "DELIVERED" }]);
    const { result, unmount } = renderHook(() => useLive(fetcher, { onlinePollMs: 15000 }));
    await act(async () => {});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual([{ status: "PICKED_UP" }]);
    await act(async () => { vi.advanceTimersByTime(15000); await Promise.resolve(); });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual([{ status: "DELIVERED" }]);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
});

it("ignores older overlapping results and aborts pending fetches on unmount", async () => {
    const requests = [];
    const fetcher = vi.fn((signal) => {
        const request = deferred();
        requests.push({ ...request, signal });
        return request.promise;
    });
    const { result, unmount } = renderHook(() => useLive(fetcher));
    await act(async () => {});
    const oldRequest = requests[0];

    let newReload;
    act(() => { newReload = result.current.reload(); });
    const latestRequest = requests[1];
    expect(oldRequest.signal.aborted).toBe(true);

    await act(async () => {
        latestRequest.resolve("new claim state");
        await newReload;
    });
    await act(async () => { oldRequest.resolve("stale claim state"); await oldRequest.promise; });
    expect(result.current.data).toBe("new claim state");

    let pendingReload;
    act(() => { pendingReload = result.current.reload(); });
    const pending = requests[2];
    unmount();
    expect(pending.signal.aborted).toBe(true);
    pending.reject(new DOMException("Aborted", "AbortError"));
    await pendingReload;
});

it("clears previous-user data immediately when the fetch identity changes", async () => {
    const nextUser = deferred();
    let userId = "A";
    const fetcher = vi.fn(() => userId === "A" ? Promise.resolve("user A claims") : nextUser.promise);
    const { result, rerender } = renderHook(({ userId }) => useLive(fetcher, { deps: [userId] }), { initialProps: { userId: "A" } });
    await act(async () => {});
    expect(result.current.data).toBe("user A claims");
    userId = "B";
    rerender({ userId: "B" });
    expect(result.current.data).toBeNull();
});
