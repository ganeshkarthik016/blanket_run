import { useState } from "react";
import AppShell from "../components/layout/AppShell.jsx";
import Button from "../components/ui/Button.jsx";
import Stepper from "../components/ui/Stepper.jsx";
import { demoService } from "../services/index.js";
import { errorText } from "../utils/format.js";
import { useLanguage } from "../context/LanguageContext.jsx";

function Numbers({ result }) {
    const { t } = useLanguage();
    const rows = [
        [t("race.rowStock"), result.stock],
        [t("race.rowVolunteers"), result.volunteers],
        [t("race.rowAsked", { volunteers: result.volunteers, qty: result.qtyEach }), result.requested],
        [t("race.rowWon"), result.won],
        [t("race.rowRejected"), result.rejected],
        [t("race.rowReserved"), result.reserved],
        [t("race.rowOversold"), result.oversold, true],
    ];
    return (
        <table className="w-full text-sm">
            <tbody>
                {rows.map(([label, value, big]) => (
                    <tr key={label} className="border-b border-line last:border-0">
                        <td className="py-2 text-muted">{label}</td>
                        <td className={`py-2 text-right font-bold tabular-nums ${big ? "text-lg" : ""}`}>{value}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export default function RaceTest() {
    const { t } = useLanguage();
    const [setup, setSetup] = useState({ stock: 30, volunteers: 20, qty: 5 });
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const set = (key) => (value) => setSetup({ ...setup, [key]: value });

    const run = async () => {
        setBusy(true);
        setError("");
        try {
            setResult(await demoService.race(setup));
        } catch (err) {
            setError(err.api?.code === "NOT_FOUND" ? t("race.off") : errorText(err, t));
        } finally {
            setBusy(false);
        }
    };

    return (
        <AppShell>
            <h2 className="text-3xl font-extrabold">{t("race.title")}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t("race.intro")}</p>

            <div className="mt-6 flex flex-wrap items-end gap-5 rounded-xl bg-white p-4 ring-1 ring-line">
                <label className="text-sm">
                    <span className="mb-1 block font-bold text-muted">{t("race.stock")}</span>
                    <Stepper value={setup.stock} onChange={set("stock")} min={1} max={200} label={t("race.stock")} />
                </label>
                <label className="text-sm">
                    <span className="mb-1 block font-bold text-muted">{t("race.volunteers")}</span>
                    <Stepper value={setup.volunteers} onChange={set("volunteers")} min={2} max={40} label={t("race.volunteers")} />
                </label>
                <label className="text-sm">
                    <span className="mb-1 block font-bold text-muted">{t("race.each")}</span>
                    <Stepper value={setup.qty} onChange={set("qty")} min={1} max={20} label={t("race.each")} />
                </label>
                <Button tone="warm" busy={busy} onClick={run} className="min-w-40">
                    {t("race.run")}
                </Button>
            </div>
            {error && <p className="mt-4 font-bold text-madder">{error}</p>}

            {result && (
                <section className="mt-8" aria-live="polite">
                    <div className={`rounded-xl p-5 text-white ${result.balanced ? "bg-night" : "bg-madder"}`}>
                        <p className="font-display text-5xl font-extrabold tabular-nums">{t("race.oversold", { n: result.oversold })}</p>
                        <p className="mt-2 text-white/80">
                            {t("race.summary", { won: result.won, volunteers: result.volunteers, ms: result.tookMs })}{" "}
                            {t(result.balanced ? "race.agree" : "race.failed")}
                            {result.retries > 0 && " " + t("race.retries", { n: result.retries })}
                        </p>
                    </div>

                    <div className="mt-4 grid gap-4 md:grid-cols-[1.2fr_1fr]">
                        <div className="rounded-xl bg-white p-4 ring-1 ring-line">
                            <h3 className="font-bold">{t("race.every")}</h3>
                            <ul className="mt-3 grid grid-cols-5 gap-2 sm:grid-cols-8">
                                {result.attempts.map((a, i) => (
                                    <li
                                        key={a.volunteerId}
                                        className={`flex aspect-square flex-col items-center justify-center rounded-md text-xs font-bold ${
                                            a.won ? "bg-wool text-night" : "bg-frost text-muted ring-1 ring-line"
                                        }`}
                                        title={t(a.won ? "race.wonTitle" : "race.lostTitle", { n: i + 1, ms: a.ms, code: a.code })}
                                    >
                                        <span>{i + 1}</span>
                                        <span className="font-normal">{a.won ? t("race.got", { qty: result.qtyEach }) : t("race.late")}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="rounded-xl bg-white p-4 ring-1 ring-line">
                            <Numbers result={result} />
                        </div>
                    </div>

                    <ul className="mt-4 space-y-2 rounded-xl bg-white p-4 text-sm ring-1 ring-line">
                        {Object.entries(result.checks).map(([key, ok]) => (
                            <li key={key} className="flex gap-3">
                                <span className={`font-bold ${ok ? "text-moss" : "text-madder"}`}>{t(ok ? "race.pass" : "race.fail")}</span>
                                <span>{t("race." + key)}</span>
                            </li>
                        ))}
                        <li className="flex gap-3">
                            <span className={`font-bold ${result.cleanedUp ? "text-moss" : "text-madder"}`}>{t(result.cleanedUp ? "race.done" : "race.fail")}</span>
                            <span>{t("race.cleaned")}</span>
                        </li>
                    </ul>
                </section>
            )}
        </AppShell>
    );
}
