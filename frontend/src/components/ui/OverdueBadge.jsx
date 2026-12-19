import { useLanguage } from "../../context/LanguageContext.jsx";

// Shown on a trip that passed its hand-over time
export default function OverdueBadge() {
    const { t } = useLanguage();
    return (
        <span className="ml-2 inline-block rounded-full bg-madder px-2 py-0.5 text-xs font-bold text-white">
            {t("trip.overdueBadge")}
        </span>
    );
}
