import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { getCookie, setCookie } from "../auth/cookies.js";
import { translator } from "../i18n/translate.js";

const COOKIE = "br-language";
const LanguageContext = createContext({ lang: "en", t: translator("en"), setLang: () => {} });

export const useLanguage = () => useContext(LanguageContext);

export function LanguageProvider({ children }) {
    const [lang, select] = useState(() => {
        try {
            return getCookie(COOKIE) === "hi" ? "hi" : "en";
        } catch {
            return "en";
        }
    });

    useEffect(() => {
        document.documentElement.lang = lang;
    }, [lang]);

    const value = useMemo(() => ({
        lang,
        t: translator(lang),
        setLang(next) {
            if (next !== "en" && next !== "hi") return;
            select(next);
            try {
                setCookie(COOKIE, next, 365);
            } catch {
                // The current page still works when the browser blocks cookies.
            }
        },
    }), [lang]);

    return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
