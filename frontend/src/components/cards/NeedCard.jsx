import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import LiveTrip from "./LiveTrip.jsx";
import { needService, claimService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import { useToast } from "../../context/ToastContext.jsx";
import { placeName } from "../../hooks/usePlaces.js";
import { itemLabel, errorText } from "../../utils/format.js";
import Urgency from "../ui/Urgency.jsx";
import StockStripe from "../ui/StockStripe.jsx";
import Stepper from "../ui/Stepper.jsx";
import Button from "../ui/Button.jsx";
import OverdueBadge from "../ui/OverdueBadge.jsx";
import { ReceiptDialog } from "./ReceiptCard.jsx";

const STATUS_TEXT = { OPEN: "need.looking", COVERED: "need.covered", FULFILLED: "need.fulfilled", CANCELLED: "status.cancelled" };
const TRIP_TEXT = { CLAIMED: "need.going", PICKED_UP: "need.coming", DELIVERED: "status.delivered" };

// One need on the shelter's page, with its handoff code and the trips coming to it
export default function NeedCard({ need, places, onChange }) {
    const { t } = useLanguage();
    const toast = useToast();
    const [editing, setEditing] = useState(false);
    const [qty, setQty] = useState(need.qtyNeeded);
    const [busy, setBusy] = useState("");
    const [receiptClaim, setReceiptClaim] = useState(null);
    const trips = useLive(() => needService.claims(need.needId), { deps: [need.needId, need.version] });

    const closed = need.status === "CANCELLED" || need.status === "FULFILLED";
    const incoming = (trips.data || []).filter((c) => TRIP_TEXT[c.status]);

    const run = async (name, action, done) => {
        setBusy(name);
        try {
            await action();
            toast(done);
            setEditing(false);
        } catch (error) {
            toast(errorText(error, t), "error");
        } finally {
            setBusy("");
            onChange();
            trips.reload();
        }
    };

    return (
        <article className={`rounded-xl bg-white p-4 ring-1 ring-line ${closed ? "opacity-70" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
                <Urgency level={need.urgency} />
                <span className="text-sm text-muted">{t(STATUS_TEXT[need.status])}</span>
            </div>

            <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
                <h3 className="text-xl font-bold">{itemLabel(need, need.qtyNeeded, t)}</h3>
                {!closed && need.codeLocked && (
                    <div className="text-right">
                        <p className="text-sm font-bold text-madder">{t("need.locked")}</p>
                        <Button type="button" busy={busy === "reset"} disabled={!!busy}
                            onClick={() => run("reset", () => needService.resetCode(need.needId), t("need.replaced"))}>
                            {t("need.replace")}
                        </Button>
                    </div>
                )}
                {!closed && !need.codeLocked && (
                    <p className="text-right">
                        <span className="block text-sm text-muted">{t("trip.code")}</span>
                        <span className="font-display text-3xl font-extrabold tracking-[0.15em]">{need.handoffCode}</span>
                    </p>
                )}
            </div>

            <div className="mt-3">
                <StockStripe parts={{ delivered: need.qtyDelivered, coming: need.qtyCommitted, open: need.qtyOpen }} />
            </div>

            {incoming.length > 0 && (
                <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
                    {incoming.map((c) => (
                        <li key={c.claimId}>
                            <b>{c.qty}</b> {t("need.from", { place: placeName(places, c.providerId) })}: {t(TRIP_TEXT[c.status])}
                            {c.overdue && <OverdueBadge />}
                            {c.status === "DELIVERED" && (
                                <Button type="button" tone="quiet" className="ml-2" onClick={() => setReceiptClaim(c)}>
                                    {t("receipt.open")}
                                </Button>
                            )}
                            {c.status === "PICKED_UP" && <LiveTrip claim={c} shelter={need} />}
                            {c.status === "PICKED_UP" && c.overdue && (
                                <div className="mt-2">
                                    <Button
                                        tone="danger"
                                        busy={busy === "report" + c.claimId}
                                        onClick={() => {
                                            if (confirm(t("trip.reportShelter", { qty: c.qty }))) {
                                                run("report" + c.claimId, () => claimService.notDelivered(c.claimId), t("trip.reported"));
                                            }
                                        }}
                                    >
                                        {t("trip.report")}
                                    </Button>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {!closed && !editing && (
                <div className="mt-4 flex flex-wrap gap-2">
                    <Button tone="quiet" onClick={() => setEditing(true)}>
                        {t("need.change")}
                    </Button>
                    {need.urgency !== "URGENT" && (
                        <Button tone="quiet" busy={busy === "urgent"} onClick={() => run("urgent", () => needService.update(need.needId, { urgency: "URGENT" }), t("need.marked"))}>
                            {t("need.mark")}
                        </Button>
                    )}
                    <Button
                        tone="danger"
                        busy={busy === "cancel"}
                        onClick={() => {
                            if (confirm(t("need.confirm"))) {
                                run("cancel", () => needService.cancel(need.needId), t("need.cancelled"));
                            }
                        }}
                    >
                        {t("need.cancel")}
                    </Button>
                </div>
            )}

            {editing && (
                <div className="mt-4 flex flex-wrap items-end gap-3 rounded-lg bg-frost p-3">
                    <div>
                        <p className="mb-1 text-sm text-muted">{t("need.total")}</p>
                        <Stepper value={qty} onChange={setQty} min={Math.max(need.qtyDelivered, 0)} max={10000} label={t("need.amount")} />
                    </div>
                    <Button busy={busy === "save"} onClick={() => run("save", () => needService.update(need.needId, { qty }), t("need.updated", { qty }))}>
                        {t("need.save")}
                    </Button>
                    <Button tone="quiet" onClick={() => setEditing(false)}>
                        {t("need.keep", { qty: need.qtyNeeded })}
                    </Button>
                    {qty < need.qtyCommitted + need.qtyDelivered && (
                        <p className="w-full text-sm text-muted">
                            {t("need.warning", { qty: need.qtyCommitted + need.qtyDelivered - qty })}
                        </p>
                    )}
                </div>
            )}
            {receiptClaim && (
                <ReceiptDialog
                    claim={{
                        ...receiptClaim,
                        itemType: receiptClaim.itemType ?? need.itemType,
                        category: receiptClaim.category ?? need.category,
                    }}
                    item={need}
                    places={places}
                    onClose={() => setReceiptClaim(null)}
                />
            )}
        </article>
    );
}
