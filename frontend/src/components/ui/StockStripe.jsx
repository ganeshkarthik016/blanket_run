import { useLanguage } from "../../context/LanguageContext.jsx";
// Stock drawn as the stripes of a wool blanket: one band per bucket, width = share of the total.
// Bundle: available / reserved / inTransit / delivered / adjusted. Need: delivered / on the way / still open.
const BANDS = {
    available: { label: "stock.shelf", className: "bg-wool" },
    reserved: { label: "stock.claimed", className: "bg-wool-dark" },
    inTransit: { label: "trip.road", className: "bg-sky" },
    delivered: { label: "status.delivered", className: "bg-moss" },
    adjusted: { label: "stock.removed", className: "bg-stone" },
    coming: { label: "stock.coming", className: "bg-sky" },
    open: { label: "stock.open", className: "bg-madder/25" },
};

export default function StockStripe({ parts, showLegend = true }) {
    const { t } = useLanguage();
    const shown = Object.entries(parts).filter(([, value]) => value > 0);
    const total = shown.reduce((sum, [, value]) => sum + value, 0) || 1;

    return (
        <div>
            <div
                className="flex h-3 overflow-hidden rounded-sm bg-frost"
                role="img"
                aria-label={shown.map(([key, value]) => `${t(BANDS[key].label)} ${value}`).join(", ")}
            >
                {shown.map(([key, value]) => (
                    <div key={key} className={`${BANDS[key].className} border-r-2 border-white last:border-r-0`} style={{ width: `${(value / total) * 100}%` }} />
                ))}
            </div>
            {showLegend && (
                <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    {shown.map(([key, value]) => (
                        <li key={key} className="flex items-center gap-1.5">
                            <span className={`inline-block h-2.5 w-2.5 rounded-sm ${BANDS[key].className}`} />
                            {t(BANDS[key].label)} <b className="text-ink">{value}</b>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
