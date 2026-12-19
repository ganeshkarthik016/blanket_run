import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import AppShell from "../../components/layout/AppShell.jsx";
import PlacesMap from "../../components/map/PlacesMap.jsx";
import TripCard from "../../components/cards/TripCard.jsx";
import ReceiptCard, { ReceiptDialog } from "../../components/cards/ReceiptCard.jsx";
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
    [null, "volunteer.any"],
];

const DONE_TEXT = { DELIVERED: "status.delivered", CANCELLED: "status.cancelled", EXPIRED: "status.expired", RETURNED: "status.returned" };

export default function VolunteerHome() {
    const { t } = useLanguage();
    const { user, setUser } = useAuth();
    const toast = useToast();
    const places = usePlaces();
    const home = Number.isFinite(user?.homeLat) ? { lat: user.homeLat, lng: user.homeLng } : null;
    const last = Number.isFinite(user?.lastLat) ? { lat: user.lastLat, lng: user.lastLng } : null;
    const [selected, setSelected] = useState(0);
    // What the map's route shows: an active trip (claimId), a suggestion ("pickups"), or null = first active trip
    const [focus, setFocus] = useState(null);
    const [claiming, setClaiming] = useState(null);
    const [deliveryReceipt, setDeliveryReceipt] = useState(null);
    const [historyReceipt, setHistoryReceipt] = useState(null);
    const [dismissedDeliveryId, setDismissedDeliveryId] = useState(null);

    const claims = useLive((signal) => claimService.mine({ signal }), {
        onlinePollMs: 15000,
        deps: [user?.userId],
    });
    const myClaims = claims.data || [];
    const trackingActive = hasActiveDelivery(myClaims);
    // While browsing: where you are right now (used for the board request), else home area, else last delivery spot.
    // Only active deliveries publish live tracking updates to trip participants.
    const here = useHereOnce(!trackingActive);
    const fallback = here.position || home || last;
    const { position, status, retry: retryLocation } = useMyLocation(fallback, trackingActive, user?.userId);
    const locationStatus = trackingActive ? status : here.status;
    const unavailable = ["denied", "unavailable"].includes(locationStatus);
    const source = trackingActive
        ? (status === "on" ? "live" : status === "uploadFailed" ? "upload" : unavailable ? "offline" : "wait")
        : here.position ? "here" : home ? "home" : last ? "last" : unavailable ? "denied" : "wait";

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
            toast(errorText(error, t), "error");
        }
    };
    const widerReach = REACH.find(([km]) => km === null || (maxKm && km > maxKm))?.[0];
    const bundlesById = Object.fromEntries((board.data?.bundles || []).map((b) => [b.bundleId, b]));
    const needsById = Object.fromEntries((board.data?.needs || []).map((n) => [n.needId, n]));
    const active = myClaims.filter((c) => ACTIVE.includes(c.status) && c.claimId !== dismissedDeliveryId);
    const done = myClaims.filter((c) => !ACTIVE.includes(c.status)).slice(0, 5);

    const refreshAll = () => {
        board.reload();
        claims.reload();
    };

    const claim = async (suggestion, qty) => {
        setClaiming(suggestion);
        try {
            await claimService.create({ bundleId: suggestion.bundle.bundleId, needId: suggestion.need.needId, qty });
            toast(t("volunteer.claimed", { items: itemLabel(suggestion.need, qty, t), place: placeName(places, suggestion.bundle.providerId) }));
        } catch (error) {
            toast(errorText(error, t), "error");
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
        ...(position ? [{ id: "me", ...position, kind: "me", label: t("volunteer.you") }] : []),
        ...active.flatMap((c) => [
            stop(c.providerId) && c.status !== "PICKED_UP" && {
                id: `t-p-${c.claimId}`, ...stop(c.providerId), kind: "provider",
                label: t(c.status === "RETURNING" ? "map.return" : "map.pick", { place: placeName(places, c.providerId) }),
                onClick: () => setFocus(c.claimId),
            },
            stop(c.shelterId) && c.status !== "RETURNING" && {
                id: `t-s-${c.claimId}`, ...stop(c.shelterId), kind: "shelter",
                label: t("map.drop", { place: placeName(places, c.shelterId) }),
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
        ? t(focusedTrip.status === "PICKED_UP" ? "map.to" : focusedTrip.status === "RETURNING" ? "map.back" : "map.via", { place: placeName(places, focusedTrip.status === "PICKED_UP" ? focusedTrip.shelterId : focusedTrip.providerId) })
        : null;

    return (
        <AppShell>
            <PageHeader eyebrow={t("common.volunteer")} title={t("volunteer.title")} description={t("volunteer.help")} />
            {active.length > 0 && (
                <section className="mb-8">
                    <h2 className="font-display text-xl font-bold text-night">{t("volunteer.active")}</h2>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {active.filter((c) => c.claimId !== deliveryReceipt?.claimId).map((c) => (
                            <div
                                key={c.claimId}
                                onClick={() => setFocus(c.claimId)}
                                className={`rounded-xl ${focusedTrip?.claimId === c.claimId ? "ring-2 ring-wool" : ""}`}
                            >
                                <TripCard
                                    claim={c}
                                    item={itemFor(c)}
                                    places={places}
                                    needsById={needsById}
                                    onChange={refreshAll}
                                    onDelivered={setDeliveryReceipt}
                                />
                            </div>
                        ))}
                        {deliveryReceipt && (
                            <div key={deliveryReceipt.claimId}>
                                <ReceiptCard
                                    claim={deliveryReceipt}
                                    item={deliveryReceipt}
                                    places={places}
                                    onDone={() => {
                                        setDismissedDeliveryId(deliveryReceipt.claimId);
                                        setDeliveryReceipt(null);
                                        refreshAll();
                                    }}
                                />
                            </div>
                        )}
                    </div>
                </section>
            )}

            {deliveryReceipt && active.length === 0 && (
                <section className="mb-8" aria-label="Completed delivery receipt">
                    <ReceiptCard
                        claim={deliveryReceipt}
                        item={deliveryReceipt}
                        places={places}
                        onDone={() => {
                            setDismissedDeliveryId(deliveryReceipt.claimId);
                            setDeliveryReceipt(null);
                            refreshAll();
                        }}
                    />
                </section>
            )}

            <section>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-night">{t("volunteer.available")}</h2>
                    <p className="text-sm text-muted">
                        <span role="status">{t("area." + source)}</span>
                        {source === "here" && here.accuracy > 200 && (
                            <span className="block text-xs">
                                {t("area.accuracy", { distance: here.accuracy >= 1000 ? `${(here.accuracy / 1000).toFixed(1)} km` : `${here.accuracy} m` })}
                                {" "}{t("area.gps")}{" "}
                                <button type="button" className="font-bold underline" onClick={here.retry}>{t("area.retry")}</button>
                            </span>
                        )}
                        {(unavailable || status === "uploadFailed") && (
                            <button type="button" className="ml-2 font-bold underline" onClick={trackingActive ? retryLocation : here.retry}>
                                {t("volunteer.retry")}
                            </button>
                        )}
                    </p>
                </div>

                {!home && (
                    <p className="mt-3 rounded-xl bg-wool/15 px-4 py-3 text-sm ring-1 ring-wool/40">
                        {t("area.alerts")}{" "}
                        <a href="#/location" className="font-bold text-night underline">{t("area.set")}</a>
                        <span className="text-muted">{" "}{t("area.private")}</span>
                    </p>
                )}
                <fieldset className="mt-3 flex flex-wrap items-center gap-2">
                    <legend className="mb-1 w-full text-sm font-bold text-muted">{t("volunteer.reach")}</legend>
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
                            {km === null ? t(label) : label}
                        </button>
                    ))}
                    <span className="w-full text-xs text-muted">{t("volunteer.legs")}</span>
                </fieldset>

                <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(24rem,.95fr)] lg:gap-6">
                    <div className="lg:sticky lg:top-4">
                        {mapNote && (
                            <p className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-night">
                                {mapNote}
                                {suggestions.length > 0 && (
                                    <button type="button" onClick={() => setFocus("pickups")} className="text-xs underline">
                                        {t("map.switch")}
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
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-wool-dark" />{t("common.provider")}</span>
                            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-madder" />{t("common.shelter")}</span>
                            {position && <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-night" />{t("volunteer.you")}</span>}
                        </p>
                    </div>

                    <div>
                        {board.loading && <p className="text-muted">{t("volunteer.loading")}</p>}
                        {board.error && <p className="font-bold text-madder">{errorText(board.error, t)}</p>}
                        {!board.loading && !board.error && suggestions.length === 0 && tooFar === 0 && (
                            <p className="rounded-xl bg-white p-5 text-muted ring-1 ring-line">
                                {t("volunteer.empty")}
                            </p>
                        )}
                        {!board.loading && !board.error && tooFar > 0 && (
                            <p className="mb-3 rounded-xl bg-white p-4 text-sm text-muted ring-1 ring-line">
                                {t(tooFar === 1 ? "volunteer.farOne" : "volunteer.farMany", { count: tooFar, km: maxKm })}{" "}
                                <button className="font-bold text-night underline" onClick={() => setReach(widerReach)}>
                                    {widerReach ? t("volunteer.wider", { km: widerReach }) : t("volunteer.all")}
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
                    <h2 className="text-lg font-bold">{t("volunteer.earlier")}</h2>
                    <ul className="mt-2 divide-y divide-line text-sm">
                        {done.map((c) => (
                            <li key={c.claimId} className="flex justify-between gap-3 py-2">
                                <span>
                                    {t("volunteer.destination", { qty: c.qty, place: placeName(places, c.shelterId) })}
                                </span>
                                <span className="text-muted">{t(DONE_TEXT[c.status])}</span>
                                {c.status === "DELIVERED" && (
                                    <button type="button" className="font-bold text-night underline" onClick={() => setHistoryReceipt(c)}>
                                        Receipt
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {historyReceipt && (
                <ReceiptDialog
                    claim={historyReceipt}
                    item={itemFor(historyReceipt)}
                    places={places}
                    onClose={() => setHistoryReceipt(null)}
                />
            )}
        </AppShell>
    );
}
