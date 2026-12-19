import { Link } from "react-router-dom";
import { statsService } from "../services/index.js";
import { useLive } from "../hooks/useLive.js";
import { timeAgo, errorText } from "../utils/format.js";

// Public page: real totals from the database, counts only
const TILES = [
    ["deliveries", "Deliveries completed", "each one confirmed with the shelter's handoff code"],
    ["sheltersHelped", "Shelters helped", null],
    ["volunteersActive", "Volunteers who delivered", null],
    ["avgDeliveryMin", "Average minutes, pickup to shelter", null],
];

const number = (value) => (value === null || value === undefined ? "–" : value.toLocaleString("en-IN"));

export default function Impact() {
    const { data: stats, error } = useLive(() => statsService.get(), { pollMs: 30000 });

    return (
        <main className="min-h-dvh bg-frost">
            <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
                <Link to="/" className="flex items-center gap-3 font-display text-xl font-extrabold text-night">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-night text-wool" aria-hidden="true">BR</span>
                    Blanket Run
                </Link>
                <Link to="/" className="rounded-lg px-3 py-2 text-sm font-bold text-night hover:bg-white">Back</Link>
            </header>

            <section className="mx-auto max-w-5xl px-5 pb-16 sm:px-8">
                <h1 className="font-display text-4xl font-extrabold leading-tight text-night sm:text-5xl">What we've moved so far</h1>
                <p className="mt-3 max-w-2xl text-muted">Live numbers from our records. Every delivery is counted only after the shelter confirms it.</p>

                {error && <p className="mt-6 font-bold text-madder">{errorText(error)}</p>}
                {!stats && !error && <p className="mt-6 text-muted">Loading…</p>}

                {stats && (
                    <>
                        <div className="mt-8 grid gap-4 sm:grid-cols-2">
                            <div className="rounded-2xl bg-night p-6 text-white">
                                <p className="font-display text-6xl font-extrabold tabular-nums">{number(stats.blanketsDelivered)}</p>
                                <p className="mt-1 text-lg text-white/80">blankets delivered</p>
                            </div>
                            <div className="rounded-2xl bg-night p-6 text-white">
                                <p className="font-display text-6xl font-extrabold tabular-nums">{number(stats.jacketsDelivered)}</p>
                                <p className="mt-1 text-lg text-white/80">jackets delivered</p>
                            </div>
                        </div>

                        <dl className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                            {TILES.map(([key, label, note]) => (
                                <div key={key} className="rounded-2xl bg-white p-5 ring-1 ring-line">
                                    <dd className="font-display text-4xl font-extrabold tabular-nums text-night">{number(stats[key])}</dd>
                                    <dt className="mt-1 text-sm font-bold text-muted">{label}</dt>
                                    {note && <p className="mt-1 text-xs text-muted">{note}</p>}
                                </div>
                            ))}
                        </dl>

                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                            <p className={`rounded-2xl p-5 ${stats.urgentOpen ? "bg-madder/10 text-madder" : "bg-white text-muted ring-1 ring-line"}`}>
                                <span className="font-display text-3xl font-extrabold tabular-nums">{number(stats.urgentOpen)}</span>{" "}
                                <span className="font-bold">urgent {stats.urgentOpen === 1 ? "request" : "requests"} still open</span>
                                {stats.urgentOpen > 0 && (
                                    <Link to="/register" className="mt-1 block text-sm font-bold underline">Volunteer to carry one</Link>
                                )}
                            </p>
                            <p className={`rounded-2xl p-5 ${stats.stockMismatches ? "bg-madder/10 text-madder" : "bg-moss/10 text-moss"}`}>
                                <span className="font-display text-3xl font-extrabold tabular-nums">{number(stats.stockMismatches)}</span>{" "}
                                <span className="font-bold">stock mismatches</span>
                                <span className="mt-1 block text-sm">
                                    {stats.stockMismatches
                                        ? "Some numbers don't add up. The team has been told."
                                        : "Every blanket and jacket is counted exactly once: on the shelf, claimed, on the road, delivered or written off."}
                                </span>
                            </p>
                        </div>

                        <p className="mt-6 text-xs text-muted">Updated {timeAgo(stats.updatedAt)}. Refreshes every 30 seconds.</p>
                    </>
                )}
            </section>
        </main>
    );
}