import { useState } from "react";
import AppShell from "../../components/layout/AppShell.jsx";
import PlacesMap from "../../components/map/PlacesMap.jsx";
import TripCard from "../../components/cards/TripCard.jsx";
import SuggestionRow from "../../components/cards/SuggestionRow.jsx";
import { boardService, claimService, meService } from "../../services/index.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { useToast } from "../../context/ToastContext.jsx";
import { useLive } from "../../hooks/useLive.js";
import { usePlaces, placeName } from "../../hooks/usePlaces.js";
import { hasActiveDelivery, useMyLocation } from "../../hooks/useMyLocation.js";
import { useHereOnce } from "../../hooks/useHereOnce.js";
import { itemLabel, errorText } from "../../utils/format.js";
import PageHeader from "../../components/ui/PageHeader.jsx";

const ACTIVE = ["CLAIMED", "PICKED_UP", "RETURNING"];
// How far a volunteer will go for each leg: to the pickup, and pickup to shelter (road km)
const REACH = [
    [2, "2 km"],
    [5, "5 km"],
    [10, "10 km"],
    [20, "20 km"],
    [null, "Any distance"],
];

const LOCATION_TEXT = {
    live: "Sharing your live location with this trip",
    here: "Using where you are now (not shared)",
    home: "Using your home area",
    last: "Using where your last delivery ended",
};

const DONE_TEXT = { DELIVERED: "Delivered", CANCELLED: "Cancelled", EXPIRED: "Hold ran out", RETURNED: "Returned" };

export default function VolunteerHome() {
    const { user, setUser } = useAuth();
    const toast = useToast();
    const places = usePlaces();
    const home = Number.isFinite(user?.homeLat) ? { lat: user.homeLat, lng: user.homeLng } : null;
    const last = Number.isFinite(user?.lastLat) ? { lat: user.lastLat, lng: user.lastLng } : null;
    const [selected, setSelected] = useState(0);
    // What the map's route shows: an active trip (claimId), a suggestion ("pickups"), or null = first active trip
    const [focus, setFocus] = useState(null);
    const [claiming, setClaiming] = useState(null);

    const claims = useLive((signal) => claimService.mine({ signal }), {
        onlinePollMs: 15000,
        deps: [user?.userId],
    });
    const myClaims = claims.data || [];
    const trackingActive = hasActiveDelivery(myClaims);
    // While browsing: where you are right now (read on the phone, not uploaded), else home area, else last delivery spot.
    // During a picked-up delivery: live tracking (useMyLocation), which is the only time location is sent.
    const here = useHereOnce(!trackingActive);
    const fallback = here.position || home || last;
    const { position, status, retry: retryLocation } = useMyLocation(fallback, trackingActive, user?.userId);
    const source = trackingActive && status === "on" ? "live" : here.position ? "here" : home ? "home" : last ? "last" : null;

    // Reload the board when you've moved ~100 m, not on every GPS tick
    const near = position ? { lat: +position.lat.toFixed(3), lng: +position.lng.toFixed(3) } : null;
    const maxKm = Number.isFinite(user?.travelKm) ? user.travelKm : null;
    const board = useLive(() => boardService.get({ ...(position || {}), ...(maxKm && { maxKm }) }), {
        deps: [near?.lat, near?.lng, maxKm],
    });

    const suggestions = board.data?.suggestions || [];
    const tooFar = board.data?.tooFar || 0;

    const setReach = async (km) => {
        try {
            const updated = await meService.update({ travelKm: km });
            setUser((current) => ({ ...current, travelKm: updated.travelKm ?? null }));
            setSelected(0);
        } catch (error) {
            toast(errorText(error), "error");
        }
    };
    const widerReach = REACH.find(([km]) => km === null || (maxKm && km > maxKm))?.[0];
    const bundlesById = Object.fromEntries((board.data?.bundles || []).map((b) => [b.bundleId, b]));
    const needsById = Object.fromEntries((board.data?.needs || []).map((n) => [n.needId, n]));
    const active = myClaims.filter((c) => ACTIVE.includes(c.status));
    const done = myClaims.filter((c) => !ACTIVE.includes(c.status)).slice(0, 5);

    const refreshAll = () => {
        board.reload();
        claims.reload();
    };

    const claim = async (suggestion, qty) => {
        setClaiming(suggestion);
        try {
            await claimService.create({ bundleId: suggestion.bundle.bundleId, needId: suggestion.need.needId, qty });
            toast(`Claimed ${itemLabel(suggestion.need, qty)}. Head to ${placeName(places, suggestion.bundle.providerId)}.`);
        } catch (error) {
            toast(errorText(error), "error");
        } finally {
            setClaiming(null);
            refreshAll();
        }
    };

    const itemFor = (c) => (c.itemType ? c : bundlesById[c.bundleId] || needsById[c.needId] || { itemType: "item", category: "" });

    const pick = suggestions[selected] || suggestions[0];
    const selectSuggestion = (i) => {
        setSelected(i);
        setFocus("pickups");
    };

    // Active trips stay on the map after claiming: their stops come from the saved pins
    const stop = (id) => (Number.isFinite(places[id]?.lat) ? { lat: places[id].lat, lng: places[id].lng } : null);
    const tripStops = (c) => {
        const from = stop(c.providerId);
        const to = stop(c.shelterId);
        if (c.status === "CLAIMED") return [from, to];
        if (c.status === "PICKED_UP") return [to];
        return [from]; // RETURNING
    };
    const focusedTrip = focus === "pickups" ? null : active.find((c) => c.claimId === focus) || active[0] || null;

    const points = [
        ...(position ? [{ id: "me", ...position, kind: "me", label: "You" }] : []),
        ...active.flatMap((c) => [
            stop(c.providerId) && c.status !== "PICKED_UP" && {
                id: `t-p-${c.claimId}`, ...stop(c.providerId), kind: "provider",
                label: `Your trip: ${c.status === "RETURNING" ? "bring back to" : "pick up at"} ${placeName(places, c.providerId)}`,
                onClick: () => setFocus(c.claimId),
            },
            stop(c.shelterId) && c.status !== "RETURNING" && {
                id: `t-s-${c.claimId}`, ...stop(c.shelterId), kind: "shelter",
                label: `Your trip: deliver to ${placeName(places, c.shelterId)}`,
                onClick: () => setFocus(c.claimId),
            },
        ]).filter(Boolean),
        ...suggestions.flatMap((s, i) => [
            { id: `b-${s.bundle.bundleId}`, lat: s.bundle.lat, lng: s.bundle.lng, kind: "provider", label: placeName(places, s.bundle.providerId), onClick: () => selectSuggestion(i) },
            { id: `n-${s.need.needId}`, lat: s.need.lat, lng: s.need.lng, kind: "shelter", label: placeName(places, s.need.shelterId), onClick: () => selectSuggestion(i) },
        ]),
    ];
    const stops = focusedTrip
        ? tripStops(focusedTrip).filter(Boolean)
        : pick ? [{ lat: pick.bundle.lat, lng: pick.bundle.lng }, { lat: pick.need.lat, lng: pick.need.lng }] : [];
    const route = stops.length > 0 && [...(position ? [position] : []), ...stops].map((p) => [p.lat, p.lng]);
    const mapNote = focusedTrip
        ? `Showing your trip ${focusedTrip.status === "PICKED_UP" ? "to" : focusedTrip.status === "RETURNING" ? "back to" : "via"} ${placeName(places, focusedTrip.status === "PICKED_UP" ? focusedTrip.shelterId : focusedTrip.providerId)}`
        : null;

    return (
        <AppShell>
            <PageHeader eyebrow="Volunteer" title="Find a nearby pickup" description="Choose a request, collect the items, and confirm delivery with the shelter's handoff code." />
            {active.length > 0 && (
                <section className="mb-8">
                    <h2 className="font-display text-xl font-bold text-night">Your active trips</h2>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {active.map((c) => (
                            <div
                                key={c.claimId}
                                onClick={() => setFocus(c.claimId)}
                                className={`rounded-xl ${focusedTrip?.claimId === c.claimId ? "ring-2 ring-wool" : ""}`}
                            >
                                <TripCard claim={c} item={itemFor(c)} places={places} needsById={needsById} onChange={refreshAll} />
                            </div>
                        ))}
                    </div>
                </section>
            )}

            <section>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-night">Available nearby</h2>
                    <p className="text-sm text-muted">
                        {LOCATION_TEXT[source] || "Turn on location to sort by distance"}
                        {source === "here" && here.accuracy > 200 && (
                            <span className="block text-xs">
                                Accurate to about {here.accuracy >= 1000 ? `${(here.accuracy / 1000).toFixed(1)} km` : `${here.accuracy} m`}.
                                {" "}Laptops guess from Wi-Fi; a phone with GPS is much closer.{" "}
                                <button type="button" className="font-bold underline" onClick={here.retry}>Try again</button>
                            </span>
                        )}
                        {trackingActive && ["denied", "unavailable"].includes(status) && (
                            <button type="button" className="ml-2 font-bold underline" onClick={retryLocation}>
                                Retry location
                            </button>
                        )}
                    </p>
                </div>

                {!home && (
                    <p className="mt-3 rounded-xl bg-wool/15 px-4 py-3 text-sm ring-1 ring-wool/40">
                        Get alerts for pickups near home.{" "}
                        <a href="#/location" className="font-bold text-night underline">Set your home area</a>
                        <span className="text-muted"> (only used for alerts, never shown to anyone)</span>
                    </p>
                )}
                <fieldset className="mt-3 flex flex-wrap items-center gap-2">
                    <legend className="mb-1 w-full text-sm font-bold text-muted">How far will you go?</legend>
                    {REACH.map(([km, label]) => (
                        <button
                            key={label}
                            type="button"
                            aria-pressed={maxKm === km}
                            onClick={() => setReach(km)}
                            className={`min-h-10 rounded-full px-4 text-sm font-bold ring-1 ${
                                maxKm === km ? "bg-night text-white ring-night" : "bg-white text-ink ring-line hover:bg-frost"
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                    <span className="w-full text-xs text-muted">Both trips count: you to the pickup, and the pickup to the shelter.</span>
                </fieldset>

                <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(24rem,.95fr)] lg:gap-6">
                    <div className="lg:sticky lg:top-4">
                        {mapNote && (
                            <p className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-night">
                                {mapNote}
                                {suggestions.length > 0 && (
                                    <button type="button" onClick={() => setFocus("pickups")} className="text-xs underline">
                                        Show pickups instead
                                    </button>
                                )}
                            </p>
                        )}
                        <div className="overflow-hidden rounded-2xl bg-white p-2 shadow-sm ring-1 ring-line">
                            <PlacesMap
                                points={points}
                                route={route}
                                circle={position && maxKm ? { ...position, km: maxKm } : undefined}
                                className="h-64 sm:h-80 lg:h-[min(68vh,42rem)]"
                            />
                        </div>
                        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 px-1 text-xs font-medium text-muted">
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-wool-dark" />Collection point</span>
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-madder" />Shelter</span>
                            {position && <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-night" />You</span>}
                        </p>
                    </div>

                    <div>
                        {board.loading && <p className="text-muted">Loading the board…</p>}
                        {board.error && <p className="font-bold text-madder">{errorText(board.error)}</p>}
                        {!board.loading && !board.error && suggestions.length === 0 && tooFar === 0 && (
                            <p className="rounded-xl bg-white p-5 text-muted ring-1 ring-line">
                                No pickups right now. Every open need is covered. You'll get a notification when a shelter asks for more.
                            </p>
                        )}
                        {!board.loading && !board.error && tooFar > 0 && (
                            <p className="mb-3 rounded-xl bg-white p-4 text-sm text-muted ring-1 ring-line">
                                {tooFar} {tooFar === 1 ? "pickup is" : "pickups are"} farther than {maxKm} km.{" "}
                                <button className="font-bold text-night underline" onClick={() => setReach(widerReach)}>
                                    {widerReach ? `Show up to ${widerReach} km` : "Show all"}
                                </button>
                            </p>
                        )}
                        {suggestions.length > 0 && (
                            <ul className="space-y-3 lg:max-h-[min(68vh,42rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                                {suggestions.map((s, i) => (
                                    <SuggestionRow
                                        key={`${s.bundle.bundleId}-${s.need.needId}-${s.maxQty}`}
                                        suggestion={s}
                                        places={places}
                                        selected={!focusedTrip && s === pick}
                                        onSelect={() => selectSuggestion(i)}
                                        onClaim={claim}
                                        busy={claiming === s}
                                    />
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            </section>

            {done.length > 0 && (
                <section className="mt-10">
                    <h2 className="text-lg font-bold">Earlier trips</h2>
                    <ul className="mt-2 divide-y divide-line text-sm">
                        {done.map((c) => (
                            <li key={c.claimId} className="flex justify-between gap-3 py-2">
                                <span>
                                    {c.qty} to {placeName(places, c.shelterId)}
                                </span>
                                <span className="text-muted">{DONE_TEXT[c.status]}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </AppShell>
    );
}