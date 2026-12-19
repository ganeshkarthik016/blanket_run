import { useLanguage } from "../../context/LanguageContext.jsx";
const STYLE = {
    URGENT: "bg-madder text-white",
    HIGH: "bg-wool text-night",
    LOW: "bg-frost text-muted ring-1 ring-line",
};
const TEXT = { URGENT: "priority.urgent", HIGH: "priority.highShort", LOW: "priority.low" };

export default function Urgency({ level }) {
    const { t } = useLanguage();
    return <span className={`rounded px-2 py-0.5 text-xs font-bold ${STYLE[level]}`}>{TEXT[level] ? t(TEXT[level]) : level}</span>;
}
