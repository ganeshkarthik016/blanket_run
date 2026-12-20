import { useLanguage } from "../../context/LanguageContext.jsx";
import LiveTrip from "./LiveTrip.jsx";
import { useState } from "react";
import { bundleService, claimService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import { useToast } from "../../context/ToastContext.jsx";
import { placeName } from "../../hooks/usePlaces.js";
import { itemLabel, errorText, timeAgo } from "../../utils/format.js";
import StockStripe from "../ui/StockStripe.jsx";
import Stepper from "../ui/Stepper.jsx";
import Button from "../ui/Button.jsx";
import { inputClass } from "../ui/Field.jsx";
import OverdueBadge from "../ui/OverdueBadge.jsx";

const REASON_TEXT = {
    donation: "stock.donated",
    claim: "stock.claimed",
    cancel: "stock.cancelled",
    expire: "stock.expired",
    pickup: "trip.collected",
    "count at pickup": "stock.short",
    deliver: "status.delivered",
    "need lowered": "stock.lowered",
    reroute: "stock.rerouted",
    return: "status.returned",
    adjust: "stock.removed",
    "not delivered": "stock.lost",
};
const TRIP_TEXT = { CLAIMED: "stock.collect", PICKED_UP: "stock.to", RETURNING: "trip.returning" };

// One donated bundle on the collection point's page
export default function BundleCard({ bundle, places, onChange }) {
    const { t } = useLanguage();
    const toast = useToast();
    const [panel, setPanel] = useState("");
    const [writeOff, setWriteOff] = useState({ qty: 1, reason: "" });
    const [busy, setBusy] = useState("");
    const trips = useLive(() => bundleService.claims(bundle.bundleId), { deps: [bundle.bundleId, bundle.updatedAt] });
    const history = useLive(() => (panel === "history" ? bundleService.history(bundle.bundleId) : Promise.resolve(null)), {
        pollMs: 0,
        deps: [panel, bundle.updatedAt],
    });

    const active = (trips.data || []).filter((c) => TRIP_TEXT[c.status]);

    const run = async (name, action, done) => {
        setBusy(name);
        try {
            await action();
            toast(done);
            setPanel("");
        } catch (error) {
            toast(errorText(error, t), "error");
        } finally {
            setBusy("");
            onChange();
            trips.reload();
        }
    };

    const { available, reserved, inTransit, delivered, adjusted } = bundle;

    return (
        <article className="rounded-xl bg-white p-4 ring-1 ring-line">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-xl font-bold">{itemLabel(bundle, bundle.total, t)}</h3>
                <span className="text-sm text-muted">{t("stock.donated")} {timeAgo(bundle.createdAt, t)}</span>
            </div>

            <div className="mt-3">
                <StockStripe parts={{ available, reserved, inTransit, delivered, adjusted }} />
            </div>

            {active.length > 0 && (
                <ul className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
                    {active.map((c) => (
                        <li key={c.claimId} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                                <b>{c.qty}</b> {t(TRIP_TEXT[c.status])} {c.status === "PICKED_UP" && placeName(places, c.shelterId)}
                                {c.overdue && <OverdueBadge />}
                            </span>
                            {c.pickupCode && (
                                <span className="text-right" title={t(c.status === "RETURNING" ? "stock.returnHelp" : "stock.pickupHelp")}>
                                    <span className="block text-xs text-muted">{t(c.status === "RETURNING" ? "stock.returnCode" : "stock.pickupCode")}</span>
                                    <span className="font-display text-2xl font-extrabold tracking-[0.15em]">{c.pickupCode}</span>
                                </span>
                            )}
                            {c.pickupLocked && (
                                <span className="text-right">
                                    <span className="block text-sm font-bold text-madder">{t("stock.pickupLocked")}</span>
                                    <Button
                                        busy={busy === c.claimId}
                                        onClick={() => run(c.claimId, () => claimService.resetPickupCode(c.claimId), t("stock.pickupReplaced"))}
                                    >
                                        {t("stock.pickupReplace")}
                                    </Button>
                                </span>
                            )}
                            {c.status === "PICKED_UP" && <LiveTrip claim={c} shelter={places[c.shelterId]} />}
                            {c.overdue && (
                                <Button
                                    tone="danger"
                                    busy={busy === "report" + c.claimId}
                                    onClick={() => {
                                        const returning = c.status === "RETURNING";
                                        if (confirm(t(returning ? "trip.reportReturnConfirm" : "trip.reportProvider", { qty: c.qty }))) {
                                            run("report" + c.claimId, () => claimService.notDelivered(c.claimId), t("trip.reported"));
                                        }
                                    }}
                                >
                                    {t(c.status === "RETURNING" ? "trip.reportReturn" : "trip.report")}
                                </Button>
                            )}
                            {c.status === "RETURNING" && !c.pickupCode && !c.pickupLocked && (
                                <Button
                                    tone="warm"
                                    busy={busy === c.claimId}
                                    onClick={() => run(c.claimId, () => claimService.confirmReturn(c.claimId), t("stock.returned", { qty: c.qty }))}
                                >
                                    {t("stock.confirm")}
                                </Button>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
                <Button tone="quiet" onClick={() => setPanel(panel === "history" ? "" : "history")} aria-expanded={panel === "history"}>
                    {panel === "history" ? t("stock.hide") : t("stock.history")}
                </Button>
                {available > 0 && (
                    <Button tone="quiet" onClick={() => setPanel(panel === "writeOff" ? "" : "writeOff")} aria-expanded={panel === "writeOff"}>
                        {t("stock.missing")}
                    </Button>
                )}
            </div>

            {panel === "writeOff" && (
                <form
                    className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-frost p-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        run("writeOff", () => bundleService.adjust(bundle.bundleId, writeOff), t("stock.wroteOff", { qty: writeOff.qty }));
                    }}
                >
                    <div>
                        <p className="mb-1 text-sm text-muted">{t("stock.howMany")}</p>
                        <Stepper value={writeOff.qty} onChange={(qty) => setWriteOff({ ...writeOff, qty })} min={1} max={available} label={t("stock.remove")} />
                    </div>
                    <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                        <span className="text-muted">{t("stock.why")}</span>
                        <input
                            className={inputClass}
                            value={writeOff.reason}
                            onChange={(e) => setWriteOff({ ...writeOff, reason: e.target.value })}
                            placeholder={t("stock.reason")}
                            minLength={3}
                            required
                        />
                    </label>
                    <Button tone="danger" type="submit" busy={busy === "writeOff"}>
                        {t("stock.removeQty", { qty: writeOff.qty })}
                    </Button>
                </form>
            )}

            {panel === "history" && (
                <ol className="mt-3 max-h-72 divide-y divide-line overflow-y-auto rounded-lg bg-frost text-sm">
                    {(history.data?.movements || [])
                        .slice()
                        .reverse()
                        .map((m) => (
                            <li key={m.sk} className="flex justify-between gap-3 px-3 py-2">
                                <span>
                                    {REASON_TEXT[m.reason] ? t(REASON_TEXT[m.reason]) : m.reason} <b>{m.qty}</b>
                                    {m.note && <span className="text-muted">: {m.note}</span>}
                                </span>
                                <span className="shrink-0 text-muted">{timeAgo(m.createdAt, t)}</span>
                            </li>
                        ))}
                </ol>
            )}
        </article>
    );
}
