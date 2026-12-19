import { useCallback, useEffect, useRef, useState } from "react";
import { meService } from "../services/index.js";

const SEND_EVERY_MS = 20000;

export const hasActiveDelivery = (claims = []) =>
    claims.some((claim) => claim.status === "PICKED_UP");

// Volunteer only. GPS is watched only during a PICKED_UP delivery.
export function useMyLocation(fallback, enabled = true, identity = null) {
    const [trackedPosition, setTrackedPosition] = useState(() => ({ identity, position: null }));
    const [status, setStatus] = useState("off");
    const lastSent = useRef(0);
    const [retryCount, setRetryCount] = useState(0);
    const retry = useCallback(() => setRetryCount((count) => count + 1), []);

    useEffect(() => {
        if (!enabled) {
            setStatus("off");
            return;
        }
        if (!navigator.geolocation) {
            setStatus("unavailable");
            return;
        }

        let watching = true;
        let watchId;
        const requests = new Set();
        let lastPoint = null;
        lastSent.current = 0;
        setStatus("asking");

        const cleanup = () => {
            if (!watching) return;
            watching = false;
            if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
            for (const controller of requests) controller.abort();
            requests.clear();
        };
        const stop = (nextStatus) => {
            cleanup();
            setStatus(nextStatus);
        };

        let id;
        try {
            id = navigator.geolocation.watchPosition(
                ({ coords }) => {
                    if (!watching) return;
                    const next = { lat: +coords.latitude.toFixed(5), lng: +coords.longitude.toFixed(5) };
                    setTrackedPosition({ identity, position: next });
                    setStatus("on");
                    const changed = !lastPoint || next.lat !== lastPoint.lat || next.lng !== lastPoint.lng;
                    if (changed && Date.now() - lastSent.current >= SEND_EVERY_MS) {
                        lastPoint = next;
                        lastSent.current = Date.now();
                        const controller = new AbortController();
                        requests.add(controller);
                        meService.sendLocation(next.lat, next.lng, { signal: controller.signal })
                            .catch(() => {})
                            .finally(() => requests.delete(controller));
                    }
                },
                (error) => stop(error?.code === 1 ? "denied" : "unavailable"),
                { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
            );
        } catch {
            stop("unavailable");
            return cleanup;
        }
        watchId = id;
        if (!watching) navigator.geolocation.clearWatch(watchId);
        return cleanup;
    }, [enabled, identity, retryCount]);

    const position = trackedPosition.identity === identity ? trackedPosition.position : null;
    return { position: position || fallback || null, status, retry };
}
