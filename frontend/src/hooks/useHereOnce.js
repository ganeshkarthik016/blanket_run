import { useCallback, useEffect, useState } from "react";

const REFRESH_MS = 5 * 60 * 1000;

// Reads the phone's position once (and again every 5 min) only to sort and filter the board.
// The board request includes coordinates for routing, without updating the live delivery location.
// Live tracking during a delivery is separate (useMyLocation) and stays delivery-only.
export function useHereOnce(enabled = true) {
    const [position, setPosition] = useState(null);
    const [accuracy, setAccuracy] = useState(null);
    const [status, setStatus] = useState("off");
    const [tick, setTick] = useState(0);
    const retry = useCallback(() => setTick((n) => n + 1), []);

    useEffect(() => {
        if (!enabled) return;
        if (!navigator.geolocation) {
            setStatus("unavailable");
            return;
        }

        let active = true;
        setStatus("asking");
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                if (!active) return;
                setPosition({ lat: +coords.latitude.toFixed(5), lng: +coords.longitude.toFixed(5) });
                setAccuracy(Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : null);
                setStatus("on");
            },
            (error) => {
                if (!active) return;
                setPosition(null);
                setAccuracy(null);
                setStatus(error?.code === 1 ? "denied" : "unavailable");
            },
            // High accuracy uses real GPS on phones; laptops can only guess from Wi-Fi (often off by 1 km or more)
            { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20000 },
        );
        const timer = setInterval(retry, REFRESH_MS);
        return () => {
            active = false;
            clearInterval(timer);
        };
    }, [enabled, tick, retry]);

    return { position: enabled ? position : null, accuracy: enabled ? accuracy : null, status: enabled ? status : "off", retry };
}