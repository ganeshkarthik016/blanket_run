import { useLanguage } from "../../context/LanguageContext.jsx";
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
    const points = [
        ...(position ? [{ id: "me", ...position, kind: "me", label: t("volunteer.you") }] : []),
        ...suggestions.flatMap((s, i) => [
            { id: `b-${s.bundle.bundleId}`, lat: s.bundle.lat, lng: s.bundle.lng, kind: "provider", label: placeName(places, s.bundle.providerId), onClick: () => setSelected(i) },
            { id: `n-${s.need.needId}`, lat: s.need.lat, lng: s.need.lng, kind: "shelter", label: placeName(places, s.need.shelterId), onClick: () => setSelected(i) },
        ]),
    ];
    const route = pick && [
        ...(position ? [[position.lat, position.lng]] : []),
        [pick.bundle.lat, pick.bundle.lng],
        [pick.need.lat, pick.need.lng],
    ];

    return (
        <AppShell>
            <PageHeader eyebrow={t("common.volunteer")} title={t("volunteer.title")} description={t("volunteer.help")} />
            {active.length > 0 && (
                <section className="mb-8">
                    <h2 className="font-display text-xl font-bold text-night">{t("volunteer.active")}</h2>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {active.map((c) => (
                            <TripCard key={c.claimId} claim={c} item={itemFor(c)} places={places} needsById={needsById} onChange={refreshAll} />
                        ))}
                    </div>
                </section>
            )}

            <section>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-night">{t("volunteer.available")}</h2>
                    <p className="text-sm text-muted">
                        {status === "on" ? t("volunteer.live") : position ? t("volunteer.saved") : t("volunteer.enable")}
                        {trackingActive && ["denied", "unavailable"].includes(status) && (
                            <button type="button" className="ml-2 font-bold underline" onClick={retryLocation}>
                                {t("volunteer.retry")}
                            </button>
                        )}
                    </p>
                </div>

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
                    <h2 className="text-lg font-bold">{t("volunteer.earlier")}</h2>
                    <ul className="mt-2 divide-y divide-line text-sm">
                        {done.map((c) => (
                            <li key={c.claimId} className="flex justify-between gap-3 py-2">
                                <span>
                                    {t("volunteer.destination", { qty: c.qty, place: placeName(places, c.shelterId) })}
                                </span>
                                <span className="text-muted">{t(DONE_TEXT[c.status])}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </AppShell>
    );
}