import { useLanguage } from "../../context/LanguageContext.jsx";
const TONES = {
    primary: "bg-night text-white hover:bg-night-soft",
    warm: "bg-wool text-night hover:brightness-95",
    danger: "bg-white text-madder ring-1 ring-madder/40 hover:bg-madder/5",
    quiet: "bg-white text-ink ring-1 ring-line hover:bg-frost",
};

export default function Button({ tone = "primary", busy = false, className = "", children, ...props }) {
    const { t } = useLanguage();
    return (
        <button
            {...props}
            disabled={busy || props.disabled}
            className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${TONES[tone]} ${className}`}
        >
            {busy ? t("common.working") : children}
        </button>
    );
}
