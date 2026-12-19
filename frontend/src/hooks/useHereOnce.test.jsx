// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meService } from "../services/index.js";
import { useHereOnce } from "./useHereOnce.js";

describe("useHereOnce", () => {
    let geolocation;

    beforeEach(() => {
        geolocation = {
            getCurrentPosition: vi.fn((ok) => ok({ coords: { latitude: 12.971234, longitude: 77.594567 } })),
            watchPosition: vi.fn(),
            clearWatch: vi.fn(),
        };
        Object.defineProperty(navigator, "geolocation", { value: geolocation, configurable: true });
        vi.spyOn(meService, "sendLocation").mockResolvedValue({});
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it("reads the position once for the board and never uploads or watches it", () => {
        const { result } = renderHook(() => useHereOnce(true));
        expect(geolocation.getCurrentPosition).toHaveBeenCalledOnce();
        expect(geolocation.watchPosition).not.toHaveBeenCalled();
        expect(meService.sendLocation).not.toHaveBeenCalled();
        expect(result.current.position).toEqual({ lat: 12.97123, lng: 77.59457 });
        expect(result.current.status).toBe("on");
    });

    it("does nothing while a delivery is being tracked", () => {
        const { result } = renderHook(() => useHereOnce(false));
        expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
        expect(result.current.position).toBeNull();
    });

    it("reports a denied permission", () => {
        geolocation.getCurrentPosition.mockImplementation((ok, fail) => fail({ code: 1 }));
        const { result } = renderHook(() => useHereOnce(true));
        expect(result.current.status).toBe("denied");
        expect(result.current.position).toBeNull();
    });

    it("drops the old fix on permission denial and lets the volunteer retry", () => {
        const { result } = renderHook(() => useHereOnce(true));
        geolocation.getCurrentPosition.mockImplementationOnce((ok, fail) => fail({ code: 1 }));
        act(() => result.current.retry());
        expect(result.current.position).toBeNull();
        act(() => result.current.retry());
        expect(result.current.status).toBe("on");
        expect(meService.sendLocation).not.toHaveBeenCalled();
    });

    it("refreshes every 5 minutes", () => {
        vi.useFakeTimers();
        renderHook(() => useHereOnce(true));
        act(() => vi.advanceTimersByTime(5 * 60 * 1000));
        expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
    });
});