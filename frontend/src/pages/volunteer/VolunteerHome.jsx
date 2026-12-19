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
import { itemLabel, errorText } from "../../utils/format.js";
import PageHeader from "../../components/ui/PageHeader.jsx";

const ACTIVE = ["CLAIMED", "PICKED_UP", "RETURNING"];
// The saved preference is the straight-line radius from a volunteer's location to a pickup.
const REACH = [
    [2, "2 km"],
    [5, "5 km"],
    [10, "10 km"],
    [20, "20 km"],
    [null, "Any distance"],
];

const DONE_TEXT = { DELIVERED: "Delivered", CANCELLED: "Cancelled", EXPIRED: "Hold ran out", RETURNED: "Returned" };

const hasCoordinates = (point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng)
    && point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180;

export default function VolunteerHome() {
    const { user, setUser } = useAuth();
    const toast = useToast();
    const places = usePlaces();
    const saved = user?.lastLat ? { lat: user.lastLat, lng: user.lastLng } : null;
    const [selected, setSelected] = useState(0);
    const [claiming, setClaiming] = useState(null);

    const claims = useLive((signal) => claimService.mine({ signal }), {
        onlinePollMs: 15000,
        deps: [user?.userId],
    });
    const myClaims = claims.data || [];
    const trackingActive = hasActiveDelivery(myClaims);
    const { position, status, retry: retryLocation } = useMyLocation(saved, trackingActive, user?.userId);
    const locationAvailable = hasCoordinates(position);

    // Reload the board when you've moved ~100 m, not on every GPS tick
    const near = locationAvailable ? { lat: +position.lat.toFixed(3), lng: +position.lng.toFixed(3) } : null;
    const maxKm = Number.isFinite(user?.travelKm) ? user.travelKm : null;
    const board = useLive(() => boardService.get({ ...(locationAvailable ? position : {}), ...(maxKm !== null && { maxKm }) }), {
        deps: [near?.lat, near?.lng, maxKm],
    });

    const allSuggestions = board.data?.suggestions || [];
    const suggestions = allSuggestions.filter((suggestion) =>
        hasCoordinates(suggestion?.bundle) && hasCoordinates(suggestion?.need));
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
    const points = [
        ...(locationAvailable ? [{ id: "me", ...position, kind: "me", label: "You" }] : []),
        ...suggestions.flatMap((s, i) => [
            { id: `b-${s.bundle.bundleId}`, lat: s.bundle.lat, lng: s.bundle.lng, kind: "provider", label: placeName(places, s.bundle.providerId), onClick: () => setSelected(i) },
            { id: `n-${s.need.needId}`, lat: s.need.lat, lng: s.need.lng, kind: "shelter", label: placeName(places, s.need.shelterId), onClick: () => setSelected(i) },
        ]),
    ];
    const route = pick && [
        ...(locationAvailable ? [[position.lat, position.lng]] : []),
        [pick.bundle.lat, pick.bundle.lng],
        [pick.need.lat, pick.need.lng],
    ];

    return (
        <AppShell>
            <PageHeader eyebrow="Volunteer" title="Find a nearby pickup" description="Choose a request, collect the items, and confirm delivery with the shelter's handoff code." />
            {active.length > 0 && (
                <section className="mb-8">
                    <h2 className="font-display text-xl font-bold text-night">Your active trips</h2>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {active.map((c) => (
                            <TripCard key={c.claimId} claim={c} item={itemFor(c)} places={places} needsById={needsById} onChange={refreshAll} />
                        ))}
                    </div>
                </section>
            )}

            <section>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-night">Available nearby</h2>
                    <p className="text-sm text-muted">
                        {status === "on" && locationAvailable ? "Using your live location" : locationAvailable ? "Using your last saved location" : "Turn on location to sort by distance"}
                        {trackingActive && ["denied", "unavailable"].includes(status) && (
                            <button type="button" className="ml-2 font-bold underline" onClick={retryLocation}>
                                Retry location
                            </button>
                        )}
                    </p>
                </div>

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
                    <span className="w-full text-xs text-muted">Distance is measured from your location to the pickup. The pickup-to-shelter leg does not affect this filter.</span>
                    {!locationAvailable && <span className="w-full text-xs text-muted">Enable location to apply this preference to nearby pickups.</span>}
                </fieldset>

                <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(24rem,.95fr)] lg:gap-6">
                    <div className="lg:sticky lg:top-4">
                        <div className="overflow-hidden rounded-2xl bg-white p-2 shadow-sm ring-1 ring-line">
                            <PlacesMap
                                points={points}
                                route={route}
                                circle={locationAvailable && maxKm ? { ...position, km: maxKm } : undefined}
                                className="h-64 sm:h-80 lg:h-[min(68vh,42rem)]"
                            />
                        </div>
                        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 px-1 text-xs font-medium text-muted">
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-wool-dark" />Collection point</span>
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-madder" />Shelter</span>
                            {locationAvailable && <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-night" />You</span>}
                        </p>
                    </div>

                    <div>
                        {board.loading && <p className="text-muted">Loading the board…</p>}
                        {board.error && <p className="font-bold text-madder">{errorText(board.error)}</p>}
                        {!board.loading && !board.error && suggestions.length === 0 && tooFar === 0 && (
                            <p className="rounded-xl bg-white p-5 text-muted ring-1 ring-line">
                                {allSuggestions.length > 0
                                    ? "No pickups with valid location data are available."
                                    : "No pickups right now. Every open need is covered. You'll get a notification when a shelter asks for more."}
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
                                        selected={s === pick}
                                        onSelect={() => setSelected(i)}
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
