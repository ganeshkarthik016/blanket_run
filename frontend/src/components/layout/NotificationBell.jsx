import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import { notificationService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import { notificationText, timeAgo } from "../../utils/format.js";

export default function NotificationBell() {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const { data, reload } = useLive(() => notificationService.list(), { pollMs: 10000 });
    const list = data || [];
    const unread = list.filter((n) => !n.read).length;

    const markAll = async () => {
        await notificationService.markRead().catch(() => {});
        reload();
    };

    return (
        <div className="relative">
            <button
                onClick={() => setOpen(!open)}
                className="relative flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-night-soft"
                aria-label={t("bell.unread", { count: unread })}
                aria-expanded={open}
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-wool px-1 text-xs font-bold text-night">{unread}</span>
                )}
            </button>

            {open && (
                <div className="absolute right-0 z-[1100] mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-white text-ink shadow-xl ring-1 ring-line">
                    <div className="flex items-center justify-between border-b border-line px-4 py-3">
                        <h2 className="font-bold">{t("bell.title")}</h2>
                        {unread > 0 && (
                            <button onClick={markAll} className="text-sm font-bold text-night underline">
                                {t("bell.read")}
                            </button>
                        )}
                    </div>
                    <ul className="max-h-96 overflow-y-auto">
                        {list.length === 0 && <li className="px-4 py-6 text-sm text-muted">{t("bell.empty")}</li>}
                        {list.map((n) => (
                            <li key={n.sk} className={`border-b border-line px-4 py-3 last:border-0 ${n.read ? "" : "bg-wool/10"}`}>
                                <p className="text-sm font-bold">{notificationText(n.title, t)}</p>
                                <p className="text-sm text-muted">{notificationText(n.message, t)}</p>
                                <p className="mt-1 text-xs text-muted">{timeAgo(n.createdAt, t)}</p>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
