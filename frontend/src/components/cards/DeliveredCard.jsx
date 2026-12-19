import { useEffect, useRef } from "react";
import { useLanguage } from "../../context/LanguageContext.jsx";

// The one celebration in the app: shown for a few seconds after a handover is confirmed
export default function DeliveredCard({ items, place, onDone, onReceipt }) {
    const { t } = useLanguage();

    const done = useRef(onDone);
    done.current = onDone;

    // A new delivery restarts the timer; page re-renders do not
    useEffect(() => {
        const timer = setTimeout(() => done.current(), 6000);
        return () => clearTimeout(timer);
    }, [items, place]);

    return (
        <div role="status" className="mb-8 flex items-center gap-4 rounded-xl bg-moss p-5 text-white">
            <span className="pop-in grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-3xl font-extrabold text-moss" aria-hidden="true">
                ✓
            </span>
            <div>
                <p className="font-display text-2xl font-extrabold">{t("trip.doneTitle")}</p>
                <p className="font-bold">{t("trip.doneWhat", { items, place })}</p>
                <p className="text-sm text-white/85">{t("trip.doneThanks")}</p>
            </div>
            {onReceipt && (
                <button type="button" onClick={onReceipt} className="ml-auto shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-bold text-moss">
                    {t("receipt.open")}
                </button>
            )}
        </div>
    );
}
