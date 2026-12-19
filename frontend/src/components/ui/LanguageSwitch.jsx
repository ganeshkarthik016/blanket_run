import { Fragment } from "react";
import { useLanguage } from "../../context/LanguageContext.jsx";

export default function LanguageSwitch() {
    const { lang, setLang, t } = useLanguage();
    return (
        <div role="group" aria-label={t("common.language")} className="inline-flex shrink-0 items-center rounded-xl border border-current p-0.5 text-sm font-bold">
            {["en", "hi"].map(code => (
                <Fragment key={code}>
                    {code === "hi" && <span aria-hidden="true" className="px-0.5 opacity-60">|</span>}
                    <button
                        type="button"
                        lang={code}
                        aria-label={code === "en" ? "English" : "हिंदी"}
                        aria-pressed={lang === code}
                        className="min-h-10 min-w-10 rounded-lg px-2 hover:underline aria-pressed:bg-wool aria-pressed:text-night"
                        onClick={() => setLang(code)}
                    >
                        {code === "en" ? "EN" : "हिंदी"}
                    </button>
                </Fragment>
            ))}
        </div>
    );
}
