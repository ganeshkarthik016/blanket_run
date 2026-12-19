import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";
import conf from "../../conf/conf.js";
import NotificationBell from "./NotificationBell.jsx";
import { useOnboarding } from "../../context/OnboardingContext.jsx";

const ROLE_TEXT = { volunteer: "Volunteer", shelter: "Shelter", provider: "Collection point" };

export default function AppShell({ children }) {
    const { user, logout } = useAuth();
    const { replay } = useOnboarding();
    const { online } = useSocket();
    const { pathname } = useLocation();
    const onRace = pathname === "/race";

    return (
        <div className="min-h-dvh">
            <header className="bg-night text-white">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="flex min-h-16 items-center gap-3 py-3">
                        <Link to={`/${user?.role}`} className="flex shrink-0 items-center gap-2 font-display text-lg font-extrabold sm:text-xl">
                            <span className="grid h-9 w-9 place-items-center rounded-lg bg-wool text-sm text-night" aria-hidden="true">BR</span>Blanket Run
                        </Link>
                        <span className="hidden text-sm text-white/60 md:inline">{user?.name} · {ROLE_TEXT[user?.role]}</span>
                        <div className="ml-auto flex items-center gap-1 sm:gap-2">
                            <span className={`mr-1 h-2 w-2 rounded-full ${online ? "bg-moss" : "bg-white/30"}`} title={online ? "Live updates on" : "Refreshing every few seconds"} aria-label={online ? "Live updates connected" : "Live updates disconnected"} />
                            <button onClick={replay} className="min-h-10 rounded-lg px-3 text-sm font-bold text-white/80 hover:bg-night-soft hover:text-white">How it works</button>
                            <NotificationBell />
                            <button onClick={logout} className="min-h-10 rounded-lg px-3 text-sm font-bold text-white/80 hover:bg-night-soft hover:text-white">Sign out</button>
                        </div>
                    </div>
                    <nav aria-label="Dashboard navigation" className="-mx-1 flex gap-1 overflow-x-auto pb-2">
                        <NavLink to={`/${user?.role}`} end className={({ isActive }) => `shrink-0 rounded-lg px-3 py-2 text-sm font-bold ${isActive ? "bg-white/15 text-white" : "text-white/65 hover:bg-night-soft hover:text-white"}`}>
                            Dashboard
                        </NavLink>
                        <NavLink to="/location" className={({ isActive }) => `shrink-0 rounded-lg px-3 py-2 text-sm font-bold ${isActive ? "bg-white/15 text-white" : "text-white/65 hover:bg-night-soft hover:text-white"}`}>{user?.role === "volunteer" ? "Home area" : "Location"}</NavLink>
                        <NavLink to="/impact" className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white/65 hover:bg-night-soft hover:text-white">Impact</NavLink>
                        {conf.demoMode && <NavLink to={onRace ? `/${user?.role}` : "/race"} className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white/65 hover:bg-night-soft hover:text-white">{onRace ? "Back to dashboard" : "Race test"}</NavLink>}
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