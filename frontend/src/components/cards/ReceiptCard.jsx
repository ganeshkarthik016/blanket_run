import { useEffect } from "react";
import { itemLabel } from "../../utils/format.js";
import { placeName } from "../../hooks/usePlaces.js";
import { useLanguage } from "../../context/LanguageContext.jsx";
import Button from "../ui/Button.jsx";

const displayName = (places, id) =>
    id && typeof places?.[id]?.name === "string" && places[id].name.trim()
        ? placeName(places, id)
        : "";

const deliveryId = (claimId) => {
    if (typeof claimId !== "string" || !claimId.trim()) return "";
    return `BR-${claimId.trim().slice(-6).toUpperCase()}`;
};

const durationMinutes = (pickedUpAt, deliveredAt) => {
    if (typeof pickedUpAt !== "string" || typeof deliveredAt !== "string") return null;
    const pickedUp = Date.parse(pickedUpAt);
    const delivered = Date.parse(deliveredAt);
    if (!Number.isFinite(pickedUp) || !Number.isFinite(delivered) || delivered < pickedUp) return null;
    return Math.round((delivered - pickedUp) / 60000);
};

export default function ReceiptCard({ claim, item, places, onDone }) {
    const { t } = useLanguage();
    const id = deliveryId(claim?.claimId);
    const qty = Number(claim?.qty);
    const type = claim?.itemType ?? item?.itemType;
    const category = claim?.category ?? item?.category;
    const items = Number.isFinite(qty) && qty > 0
        && ["blanket", "jacket"].includes(type)
        && ["adult", "kids"].includes(category)
        ? itemLabel({ itemType: type, category }, qty, t)
        : "";
    const from = displayName(places, claim?.providerId);
    const to = displayName(places, claim?.shelterId);
    const duration = durationMinutes(claim?.pickedUpAt, claim?.deliveredAt);

    return (
        <article className="w-full rounded-2xl bg-white p-5 shadow-sm ring-1 ring-line" aria-labelledby="delivery-receipt-title">
            <h2 id="delivery-receipt-title" className="font-display text-xl font-extrabold text-night">
                {t("receipt.title")} <span aria-hidden="true">✓</span>
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
                {id && <div className="flex flex-wrap gap-1"><dt className="font-bold">{t("receipt.id")}:</dt><dd>{id}</dd></div>}
                {items && <div className="flex flex-wrap gap-1"><dt className="font-bold">{t("receipt.items")}:</dt><dd>{items}</dd></div>}
                {from && <div className="flex flex-wrap gap-1"><dt className="font-bold">{t("receipt.from")}:</dt><dd>{from}</dd></div>}
                {to && <div className="flex flex-wrap gap-1"><dt className="font-bold">{t("receipt.to")}:</dt><dd>{to}</dd></div>}
                {duration !== null && <div className="flex flex-wrap gap-1"><dt className="font-bold">{t("receipt.time")}:</dt><dd>{t("receipt.minutes", { n: duration })}</dd></div>}
            </dl>
            <p className="mt-4 rounded-xl bg-frost px-3 py-2 text-sm text-muted">
                {t("receipt.verified")}
            </p>
            {onDone && (
                <div className="mt-4 flex justify-end">
                    <Button tone="quiet" onClick={onDone}>{t("receipt.done")}</Button>
                </div>
            )}
        </article>
    );
}

export function ReceiptDialog({ claim, item, places, onClose }) {
    useEffect(() => {
        const closeOnEscape = (event) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-night/50 p-4"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div role="dialog" aria-modal="true" aria-labelledby="delivery-receipt-title" className="w-full max-w-lg">
                <ReceiptCard claim={claim} item={item} places={places} onDone={onClose} />
            </div>
        </div>
    );
}
