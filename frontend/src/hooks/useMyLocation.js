import { useCallback, useEffect, useState } from "react";
import { meService } from "../services/index.js";

const SEND_EVERY_MS = 20000;

export const hasActiveDelivery = (claims = []) =>
    claims.some((claim) => claim.status === "PICKED_UP");

// Volunteer only. GPS is watched only during a PICKED_UP delivery.
export function useMyLocation(fallback, enabled = false, identity = null) {
    const [trackedPosition, setTrackedPosition] = useState(() => ({ identity, position: null }));
    const [status, setStatus] = useState("off");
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
        let timer;
        let pending;
        let lastSent = -Infinity;
        setStatus("asking");
        setTrackedPosition({ identity, position: null });

        const cleanup = () => {
            if (!watching) return;
            watching = false;
            clearTimeout(timer);
            if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
            pending?.abort();
        };

        const failure = (error) => {
            if (!watching) return;
            cleanup();
            setStatus(error?.code === 1 ? "denied" : "unavailable");
        };

        // A stationary phone may emit no watch events. Request a fresh fix
        // instead of repeatedly stamping an old position as current.
        const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
        function refresh() {
            if (!watching) return;
            try {
                navigator.geolocation.getCurrentPosition(onPosition, failure, options);
            } catch {
                failure();
            }
        }

        function onPosition({ coords }) {
            if (!watching) return;
            const next = { lat: +coords.latitude.toFixed(5), lng: +coords.longitude.toFixed(5) };
            setTrackedPosition({ identity, position: next });
            if (pending || Date.now() - lastSent < SEND_EVERY_MS) return;
            clearTimeout(timer);
            lastSent = Date.now();
            void upload(next);
        }

        async function upload(next) {
            pending = new AbortController();
            const timeout = setTimeout(() => pending?.abort(), 12000);
            try {
                await meService.sendLocation(next.lat, next.lng, { signal: pending.signal });
                if (watching) setStatus("on");
            } catch {
                if (watching) setStatus("uploadFailed");
            } finally {
                clearTimeout(timeout);
                pending = null;
                if (watching) timer = setTimeout(refresh, SEND_EVERY_MS);
            }
        }

        try {
            watchId = navigator.geolocation.watchPosition(onPosition, failure, options);
            if (!watching) navigator.geolocation.clearWatch(watchId);
        } catch {
            failure();
        }
        return cleanup;
    }, [enabled, identity, retryCount]);

    const position = enabled && trackedPosition.identity === identity ? trackedPosition.position : null;
    return { position: position || fallback || null, status, retry };
}
