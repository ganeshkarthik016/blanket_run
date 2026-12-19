import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import { claimService } from "../../services/index.js";
import { useCountdown } from "../../hooks/useCountdown.js";
import { useToast } from "../../context/ToastContext.jsx";
import { placeName } from "../../hooks/usePlaces.js";
import { directionsUrl, hasValidCoordinates, itemLabel, errorText } from "../../utils/format.js";
import Button from "../ui/Button.jsx";
import Stepper from "../ui/Stepper.jsx";
import { inputClass } from "../ui/Field.jsx";

const STEP = { CLAIMED: "trip.go", PICKED_UP: "trip.road", RETURNING: "trip.returning" };

// One active trip for the volunteer. item: { itemType, category } of the bundle.
// onDelivered({ items, place, claim }): the page shows the thank-you and receipt, since this card leaves the list right away
export default function TripCard({ claim, item, places, needsById, onChange, onDelivered, start }) {
    const { t } = useLanguage();
    const toast = useToast();
    const [busy, setBusy] = useState("");
    const [counted, setCounted] = useState(claim.qty);
    const [code, setCode] = useState("");
    const [pickupCode, setPickupCode] = useState("");
    const countdown = useCountdown(claim.status === "CLAIMED" ? claim.claimExpiresAt : null);

    const from = placeName(places, claim.providerId);
    const to = placeName(places, claim.shelterId);
    const what = itemLabel(item, claim.qty, t);
    const collectionPoint = places?.[claim.providerId];
    const shelter = places?.[claim.shelterId];
    const navigationStops = claim.status === "CLAIMED"
        ? [collectionPoint, shelter]
        : claim.status === "PICKED_UP"
            ? [shelter]
            : claim.status === "RETURNING"
                ? [collectionPoint]
                : [];
    const canNavigate = navigationStops.length > 0 && navigationStops.every(hasValidCoordinates);

    const run = async (name, action, done) => {
        setBusy(name);
        try {
            await action();
            toast(done);
            onChange();
        } catch (error) {
            toast(errorText(error, t), "error");
            onChange();
        } finally {
            setBusy("");
        }
    };

    const deliver = () => {
        const done = { items: what, place: to };
        return run("deliver", async () => {
            const result = await claimService.deliver(claim.claimId, code);
            onDelivered?.({
                ...done,
                claim: {
                    ...claim,
                    ...(result && typeof result === "object" ? result : {}),
                    itemType: result?.itemType ?? item?.itemType ?? claim.itemType,
                    category: result?.category ?? item?.category ?? claim.category,
                },
            });
        }, t("trip.delivered", done));
    };

    const change = claim.pendingChange;
    const onTheWay = claim.status === "PICKED_UP" || claim.status === "RETURNING";
    const dueTime = claim.deliverBy ? new Date(claim.deliverBy).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
    const target = change?.suggestedNeedId && needsById[change.suggestedNeedId];

    return (
        <article className="rounded-xl bg-white p-4 ring-1 ring-line">
            <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-bold text-muted">{t(STEP[claim.status])}</p>
                {claim.status === "CLAIMED" && (
                    <p className={`text-sm font-bold tabular-nums ${countdown.left < 5 * 60000 ? "text-madder" : "text-muted"}`}>
                        {t("trip.held", { time: countdown.text })}
                    </p>
                )}
            </div>

            <h3 className="mt-1 text-lg font-bold">{what}</h3>
            <p className="text-muted">
                {claim.status === "RETURNING" ? (
                    <>{t("trip.back")} <b className="text-ink">{from}</b></>
                ) : (
                    <>{t("trip.from")} <b className="text-ink">{from}</b> {t("trip.to")} <b className="text-ink">{to}</b></>
                )}
            </p>
            {canNavigate && (
                <a
                    href={directionsUrl(navigationStops, start)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-white px-4 text-sm font-bold text-ink ring-1 ring-line transition-colors hover:bg-frost focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wool-dark"
                >
                    {t("trip.navigate")}
                </a>
            )}

            {onTheWay && claim.overdue && (
                <p role="status" className="mt-3 rounded-lg bg-madder/10 p-3 text-sm font-bold text-madder">
                    {t(claim.status === "RETURNING" ? "trip.overdueReturn" : "trip.overdue")}
                </p>
            )}
            {claim.status === "PICKED_UP" && !claim.overdue && dueTime && (
                <p className="mt-2 text-sm text-muted">{t("trip.due", { time: dueTime })}</p>
            )}

            {claim.status === "CLAIMED" && (
                <div className="mt-4 space-y-3">
                    <label className="flex flex-col gap-1 text-sm">
                        <span className="text-muted">{t("trip.pickupCode")}</span>
                        <input
                            value={pickupCode}
                            onChange={(e) => setPickupCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            placeholder={t("trip.digits")}
                            className={`${inputClass} w-32 text-center text-lg font-bold tracking-[0.3em]`}
                            aria-label={t("trip.pickupCode")}
                        />
                    </label>
                    <p className="text-sm text-muted">{t("trip.actual")}</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <Stepper value={counted} onChange={setCounted} min={1} max={claim.qty} label={t("trip.collected")} />
                        <Button
                            tone="warm"
                            busy={busy === "pickup"}
                            disabled={pickupCode.length !== 4}
                            onClick={() => run("pickup", () => claimService.pickup(claim.claimId, counted, pickupCode), t("trip.picked", { items: itemLabel(item, counted, t) }))}
                        >
                            {t("trip.confirm", { qty: counted })}
                        </Button>
                        <Button
                            tone="danger"
                            busy={busy === "cancel"}
                            onClick={() => run("cancel", () => claimService.cancel(claim.claimId), t("trip.cancelled"))}
                        >
                            {t("trip.cancel")}
                        </Button>
                    </div>
                </div>
            )}

            {claim.status === "PICKED_UP" && change && (
                <div className="mt-4 rounded-lg bg-wool/15 p-4 ring-1 ring-wool">
                    <p className="font-bold">{t("trip.fewer", { place: to })}</p>
                    <p className="mt-1 text-sm">
                        {change.dropHere > 0 ? t("trip.drop", { qty: change.dropHere }) : t("trip.none")}
                        {" "}{t("trip.extra", { qty: change.surplus })}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {target && (
                            <Button
                                busy={busy === "reroute"}
                                onClick={() =>
                                    run(
                                        "reroute",
                                        () => claimService.resolve(claim.claimId, { choice: "reroute", targetNeedId: target.needId }),
                                        t("trip.rerouted", { qty: change.surplus, place: placeName(places, target.shelterId) }),
                                    )
                                }
                            >
                                {t("trip.take", { qty: change.surplus, place: placeName(places, target.shelterId) })}
                            </Button>
                        )}
                        <Button
                            tone="quiet"
                            busy={busy === "return"}
                            onClick={() => run("return", () => claimService.resolve(claim.claimId, { choice: "return" }), t("trip.notified", { place: from, qty: change.surplus }))}
                        >
                            {t("trip.bring", { qty: change.surplus, place: from })}
                        </Button>
                    </div>
                </div>
            )}

            {claim.status === "PICKED_UP" && !change && (
                <form
                    className="mt-4 flex flex-wrap items-end gap-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        deliver();
                    }}
                >
                    <label className="flex flex-col gap-1 text-sm">
                        <span className="text-muted">{t("trip.codeFrom")}</span>
                        <input
                            value={code}
                            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                            inputMode="numeric"
                            placeholder={t("trip.digits")}
                            className={`${inputClass} w-32 text-center text-lg font-bold tracking-[0.3em]`}
                            aria-label={t("trip.code")}
                        />
                    </label>
                    <Button tone="warm" type="submit" busy={busy === "deliver"} disabled={code.length !== 4}>
                        {t("trip.deliver")}
                    </Button>
                </form>
            )}

            {claim.status === "RETURNING" && <p className="mt-3 text-sm text-muted">{t("trip.wait", { place: from })}</p>}
        </article>
    );
}
