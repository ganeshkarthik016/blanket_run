import { useLanguage } from "../../context/LanguageContext.jsx";
// - 5 + : whole numbers between min and max
export default function Stepper({ value, onChange, min = 1, max, label }) {
    const { t } = useLanguage();
    const set = (next) => onChange(Math.min(max ?? Infinity, Math.max(min, next)));

    return (
        <div className="inline-flex items-center rounded-lg ring-1 ring-line bg-white" role="group" aria-label={label}>
            <button type="button" className="h-11 w-10 text-lg font-bold disabled:opacity-30" onClick={() => set(value - 1)} disabled={value <= min} aria-label={t("common.less")}>
                −
            </button>
            <input
                type="number"
                inputMode="numeric"
                value={value}
                min={min}
                max={max}
                onChange={(e) => set(Number(e.target.value) || min)}
                className="h-11 w-12 bg-transparent text-center font-bold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                aria-label={label}
            />
            <button type="button" className="h-11 w-10 text-lg font-bold disabled:opacity-30" onClick={() => set(value + 1)} disabled={max !== undefined && value >= max} aria-label={t("common.more")}>
                +
            </button>
        </div>
    );
}
