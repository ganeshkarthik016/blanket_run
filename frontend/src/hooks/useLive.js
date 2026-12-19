import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "../context/SocketContext.jsx";

// Loads data and keeps it fresh: refetch on any WebSocket message, or every `pollMs` when the socket is off.
export function useLive(fetcher, { pollMs = 5000, onlinePollMs = 0, deps = [] } = {}) {
    const dependencyKey = JSON.stringify(deps);
    const [snapshot, setSnapshot] = useState(() => ({ key: dependencyKey, data: null, error: null }));
    const { online, subscribe } = useSocket();
    const fetcherRef = useRef(fetcher);
    const requestRef = useRef({ id: 0, controller: null });
    fetcherRef.current = fetcher;

    const reload = useCallback(async () => {
        const id = requestRef.current.id + 1;
        requestRef.current.controller?.abort();
        const controller = new AbortController();
        requestRef.current = { id, controller };
        try {
            const data = await fetcherRef.current(controller.signal);
            if (requestRef.current.id === id && !controller.signal.aborted) {
                setSnapshot({ key: dependencyKey, data, error: null });
            }
        } catch (e) {
            if (requestRef.current.id === id && !controller.signal.aborted) {
                setSnapshot((current) => ({
                    key: dependencyKey,
                    data: current.key === dependencyKey ? current.data : null,
                    error: e,
                }));
            }
        }
    }, [dependencyKey]);

    useEffect(() => {
        void reload();
        return () => {
            requestRef.current.id++;
            requestRef.current.controller?.abort();
            requestRef.current.controller = null;
        };
    }, [reload]);

    useEffect(() => subscribe(() => reload()), [subscribe, reload]);

    useEffect(() => {
        const interval = online ? onlinePollMs : pollMs;
        if (!interval) return;
        const timer = setInterval(reload, interval);
        return () => clearInterval(timer);
    }, [online, pollMs, onlinePollMs, reload]);

    const current = snapshot.key === dependencyKey;
    const data = current ? snapshot.data : null;
    const error = current ? snapshot.error : null;
    return { data, error, reload, loading: data === null && !error };
}
