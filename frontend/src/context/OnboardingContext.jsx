import LanguageSwitch from "../components/ui/LanguageSwitch.jsx";
import { useLanguage } from "./LanguageContext.jsx";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "./AuthContext.jsx";
import Button from "../components/ui/Button.jsx";

const OnboardingContext = createContext({ replay: () => {} });
const STORAGE_PREFIX = "blanket-run:onboarding:v1:";

const SLIDES = {
    provider: [
        ["tour.welcome", "tour.welcomeHelp", "heart"],
        ["tour.donate", "tour.donateHelp", "box"],
        ["tour.pin", "tour.pinHelp", "pin"],
        ["tour.track", "tour.trackHelp", "chart"],
    ],
    shelter: [
        ["tour.welcome", "tour.shelterHelp", "heart"],
        ["tour.manage", "tour.manageHelp", "list"],
        ["tour.receive", "tour.receiveHelp", "route"],
        ["tour.handoff", "tour.handoffHelp", "check"],
    ],
    volunteer: [
        ["tour.volunteer", "tour.volunteerHelp", "heart"],
        ["tour.nearby", "tour.nearbyHelp", "map"],
        ["tour.claim", "tour.claimHelp", "hand"],
        ["tour.collect", "tour.collectHelp", "box"],
        ["tour.deliver", "tour.deliverHelp", "check"],
    ],
};

const ICON_PATHS = {
    heart: <><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" /></>,
    box: <><path d="m3 7 9-4 9 4-9 4-9-4Z" /><path d="M3 7v10l9 4 9-4V7M12 11v10" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    chart: <><path d="M4 19V5m0 14h17" /><path d="m7 15 4-4 3 2 6-7" /></>,
    list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></>,
    route: <><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h3a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3" /></>,
    check: <><path d="m5 12 4 4L19 6" /><circle cx="12" cy="12" r="10" /></>,
    map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" /><path d="M9 3v15m6-12v15" /></>,
    hand: <><path d="M8 11V5a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v8-6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-5-2l-4-4a2 2 0 0 1 3-3l2 2" /></>,
};

function SlideIcon({ name }) {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-12 w-12" aria-hidden="true">{ICON_PATHS[name]}</svg>;
}

function OnboardingModal({ role, onClose }) {
    const { t } = useLanguage();
    const slides = SLIDES[role] || SLIDES.volunteer;
    const [index, setIndex] = useState(0);
    const titleId = "onboarding-title";
    const slide = slides[index];

    useEffect(() => {
        const closeOnEscape = (event) => { if (event.key === "Escape") onClose(); };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [onClose]);

    return (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-night/70 p-3 backdrop-blur-sm sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
            <section role="dialog" aria-modal="true" aria-labelledby={titleId} className="my-auto w-full max-w-xl overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-white/20">
                <div className="relative bg-night px-6 pb-8 pt-7 text-white sm:px-9 sm:pb-10 sm:pt-9">
                    <LanguageSwitch />
                    <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-lg px-3 py-2 text-sm font-bold text-white/70 hover:bg-white/10 hover:text-white" aria-label={t("tour.skipLabel")}>{t("tour.skip")}</button>
                    <p className="text-xs font-bold uppercase tracking-[.18em] text-wool">{t("tour.intro")}</p>
                    <div key={index} className="mt-8 animate-[fade-in_.2s_ease-out]">
                        <div className="grid h-20 w-20 place-items-center rounded-2xl bg-wool/15 text-wool"><SlideIcon name={slide[2]} /></div>
                        <h2 id={titleId} className="mt-6 font-display text-3xl font-extrabold sm:text-4xl">{t(slide[0])}</h2>
                        <p className="mt-3 max-w-lg text-base leading-relaxed text-white/75">{t(slide[1])}</p>
                    </div>
                </div>
                <div className="px-5 py-5 sm:px-9 sm:py-6">
                    <div className="mb-5 flex items-center justify-between gap-4">
                        <p className="text-sm font-bold text-muted">{index + 1} <span className="font-normal">{t("tour.of", { total: slides.length })}</span></p>
                        <div className="flex gap-1.5" aria-label={t("tour.slide", { number: index + 1, total: slides.length })}>
                            {slides.map((_, dot) => <span key={dot} className={`h-2 rounded-full ${dot === index ? "w-7 bg-wool-dark" : "w-2 bg-line"}`} />)}
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <Button type="button" tone="quiet" onClick={() => setIndex((value) => Math.max(0, value - 1))} disabled={index === 0}>{t("tour.previous")}</Button>
                        {index === slides.length - 1
                            ? <Button type="button" tone="warm" onClick={onClose}>{t("tour.finish")}</Button>
                            : <Button type="button" onClick={() => setIndex((value) => Math.min(slides.length - 1, value + 1))}>{t("tour.next")} <span aria-hidden="true">→</span></Button>}
                    </div>
                </div>
            </section>
        </div>
    );
}

export function OnboardingProvider({ children }) {
    const { user } = useAuth();
    const [open, setOpen] = useState(false);
    const key = user?.userId ? `${STORAGE_PREFIX}${user.userId}` : "";

    useEffect(() => {
        if (!key) { setOpen(false); return; }
        setOpen(localStorage.getItem(key) !== "done");
    }, [key]);

    const close = () => {
        if (key) localStorage.setItem(key, "done");
        setOpen(false);
    };
    const value = useMemo(() => ({ replay: () => setOpen(true) }), []);

    return (
        <OnboardingContext.Provider value={value}>
            {children}
            {open && user && <OnboardingModal key={user.userId} role={user.role} onClose={close} />}
        </OnboardingContext.Provider>
    );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useOnboarding = () => useContext(OnboardingContext);
