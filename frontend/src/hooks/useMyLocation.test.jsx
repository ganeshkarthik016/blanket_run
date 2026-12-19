// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { meService } from "../services/index.js";
import { hasActiveDelivery, useMyLocation } from "./useMyLocation.js";

let success;
let failure;
let geolocation;

beforeEach(() => {
    success = null;
    failure = null;
    geolocation = {
        watchPosition: vi.fn((onSuccess, onFailure) => {
            success = onSuccess;
            failure = onFailure;
            return 17;
        }),
        clearWatch: vi.fn(),
    };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: geolocation });
    vi.spyOn(meService, "sendLocation").mockResolvedValue({});
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("volunteer location lifecycle", () => {
    it("does not start a GPS watcher without a picked-up delivery", () => {
        const { result } = renderHook(() => useMyLocation(null, false));
        expect(geolocation.watchPosition).not.toHaveBeenCalled();
        expect(result.current.status).toBe("off");
    });

    it("starts tracking for PICKED_UP only and handles multiple deliveries", async () => {
        const claimed = [{ status: "CLAIMED" }];
        const pickedUp = [{ status: "PICKED_UP" }];
        const two = [{ status: "PICKED_UP" }, { status: "PICKED_UP" }];
        expect(hasActiveDelivery(claimed)).toBe(false);
        expect(hasActiveDelivery(pickedUp)).toBe(true);
        expect(hasActiveDelivery(two.slice(1))).toBe(true);
        expect(hasActiveDelivery(two.map(() => ({ status: "DELIVERED" })))).toBe(false);

        const { result, rerender } = renderHook(({ claims }) => useMyLocation(null, hasActiveDelivery(claims)), { initialProps: { claims: two } });
        expect(geolocation.watchPosition).toHaveBeenCalledOnce();
        await act(async () => success({ coords: { latitude: 12.97, longitude: 77.59 } }));
        expect(result.current.status).toBe("on");
        expect(meService.sendLocation).toHaveBeenCalledWith(12.97, 77.59, expect.objectContaining({ signal: expect.any(AbortSignal) }));

        rerender({ claims: [{ status: "DELIVERED" }, { status: "PICKED_UP" }] });
        expect(geolocation.watchPosition).toHaveBeenCalledOnce();
        expect(geolocation.clearWatch).not.toHaveBeenCalled();
        rerender({ claims: [{ status: "DELIVERED" }, { status: "DELIVERED" }] });
        expect(geolocation.clearWatch).toHaveBeenCalledWith(17);
    });

    it("stops on deactivation, aborts pending requests, and ignores stale callbacks", () => {
        meService.sendLocation.mockImplementation((lat, lng, { signal }) => new Promise((resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        }));
        const { result, rerender } = renderHook(({ enabled }) => useMyLocation(null, enabled), { initialProps: { enabled: true } });
        act(() => success({ coords: { latitude: 12.97, longitude: 77.59 } }));
        const [, , request] = meService.sendLocation.mock.calls[0];
        rerender({ enabled: false });

        expect(geolocation.clearWatch).toHaveBeenCalledWith(17);
        expect(request.signal.aborted).toBe(true);
        expect(result.current.status).toBe("off");
        act(() => success({ coords: { latitude: 13, longitude: 78 } }));
        expect(meService.sendLocation).toHaveBeenCalledOnce();
    });

    it("refreshes a stationary fix, reports a failed upload and stops retries on delivery", async () => {
        vi.useFakeTimers();
        const fix = { coords: { latitude: 12.97, longitude: 77.59 } };
        geolocation.getCurrentPosition = vi.fn(ok => ok(fix));
        meService.sendLocation.mockRejectedValueOnce(new Error("offline"));
        const { result, rerender } = renderHook(enabled => useMyLocation(null, enabled), { initialProps: true });
        await act(async () => success(fix));
        expect(result.current.status).toBe("uploadFailed");
        await act(async () => vi.advanceTimersByTimeAsync(20000));
        expect(result.current.status).toBe("on");
        await act(async () => vi.advanceTimersByTimeAsync(20000));
        expect(meService.sendLocation).toHaveBeenCalledTimes(3);
        rerender(false);
        await act(async () => vi.advanceTimersByTimeAsync(60000));
        expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
        expect(result.current.position).toBeNull();
    });

    it("clears a healthy watcher on unmount", () => {
        const { unmount } = renderHook(() => useMyLocation(null, true));
        unmount();
        expect(geolocation.clearWatch).toHaveBeenCalledWith(17);
    });

    it("drops the previous user's coordinates and watcher on identity change", () => {
        const { result, rerender } = renderHook(({ identity, enabled }) => useMyLocation(null, enabled, identity), {
            initialProps: { identity: "user-a", enabled: true },
        });
        act(() => success({ coords: { latitude: 12.97, longitude: 77.59 } }));
        expect(result.current.position).toEqual({ lat: 12.97, lng: 77.59 });
        rerender({ identity: "user-b", enabled: false });
        expect(result.current.position).toBeNull();
        expect(geolocation.clearWatch).toHaveBeenCalledWith(17);
        act(() => success({ coords: { latitude: 13, longitude: 78 } }));
        expect(meService.sendLocation).toHaveBeenCalledOnce();
    });

    it("stops the watcher after permission denial", () => {
        const { result } = renderHook(() => useMyLocation(null, true));
        act(() => failure({ code: 1 }));
        expect(result.current.status).toBe("denied");
        expect(geolocation.clearWatch).toHaveBeenCalledWith(17);
    });

    it("can restart after permission or GPS errors", () => {
        const { result } = renderHook(() => useMyLocation(null, true));
        act(() => failure({ code: 1 }));
        expect(result.current.status).toBe("denied");
        act(() => result.current.retry());
        expect(geolocation.watchPosition).toHaveBeenCalledTimes(2);
    });
});
