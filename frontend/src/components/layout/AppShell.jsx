import LanguageSwitch from "../ui/LanguageSwitch.jsx";
import { useLanguage } from "../../context/LanguageContext.jsx";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";
import conf from "../../conf/conf.js";
import NotificationBell from "./NotificationBell.jsx";
import { useOnboarding } from "../../context/OnboardingContext.jsx";

const ROLE_TEXT = { volunteer: "common.volunteer", shelter: "common.shelter", provider: "common.provider" };

export default function AppShell({ children }) {
    const { t } = useLanguage();
    const { user, logout } = useAuth();
    const { replay } = useOnboarding();
    const { online } = useSocket();
    const { pathname } = useLocation();
    const onRace = pathname === "/race";

    return (
        <div className="min-h-dvh">
            <header className="bg-night text-white">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="flex min-h-16 flex-wrap items-center gap-3 py-3">
                        <Link to={`/${user?.role}`} className="flex shrink-0 items-center gap-2 font-display text-lg font-extrabold sm:text-xl">
                            <span className="grid h-9 w-9 place-items-center rounded-lg bg-wool text-sm text-night" aria-hidden="true">BR</span>Blanket Run
                        </Link>
                        <span className="hidden text-sm text-white/60 md:inline">{user?.name} · {t(ROLE_TEXT[user?.role])}</span>
                        <div className="ml-auto flex flex-wrap items-center gap-1 sm:gap-2">
                            <span className={`mr-1 h-2 w-2 rounded-full ${online ? "bg-moss" : "bg-white/30"}`} title={online ? t("nav.online") : t("nav.polling")} aria-label={online ? t("nav.connected") : t("nav.disconnected")} />
                            <button onClick={replay} className="min-h-10 rounded-lg px-3 text-sm font-bold text-white/80 hover:bg-night-soft hover:text-white">{t("common.how")}</button>
                            <LanguageSwitch />
                            <NotificationBell />
                            <button onClick={logout} className="min-h-10 rounded-lg px-3 text-sm font-bold text-white/80 hover:bg-night-soft hover:text-white">{t("common.signOut")}</button>
                        </div>
                    </div>
                    <nav aria-label={t("nav.menu")} className="-mx-1 flex gap-1 overflow-x-auto pb-2">
                        <NavLink to={`/${user?.role}`} end className={({ isActive }) => `shrink-0 rounded-lg px-3 py-2 text-sm font-bold ${isActive ? "bg-white/15 text-white" : "text-white/65 hover:bg-night-soft hover:text-white"}`}>
                            {t("nav.dashboard")}
                        </NavLink>
                        <NavLink to="/location" className={({ isActive }) => `shrink-0 rounded-lg px-3 py-2 text-sm font-bold ${isActive ? "bg-white/15 text-white" : "text-white/65 hover:bg-night-soft hover:text-white"}`}>{user?.role === "volunteer" ? t("area.name") : t("nav.location")}</NavLink>
                        <NavLink to="/impact" className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white/65 hover:bg-night-soft hover:text-white">{t("nav.impact")}</NavLink>
                        {conf.demoMode && <NavLink to={onRace ? `/${user?.role}` : "/race"} className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white/65 hover:bg-night-soft hover:text-white">{onRace ? t("nav.back") : t("race.title")}</NavLink>}
                    </nav>
                </div>
                {/* the blanket's border stripe */}
                <div className="flex h-1.5" aria-hidden="true">
                    <div className="flex-[5] bg-wool" />
                    <div className="flex-1 bg-madder" />
                    <div className="flex-[2] bg-sky" />
                    <div className="flex-1 bg-madder" />
                    <div className="flex-[5] bg-wool" />
                </div>
            </header>
            <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">{children}</main>
        </div>
    );
}