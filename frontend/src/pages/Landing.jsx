import { Link } from "react-router-dom";

const steps = [
    { number: "01", title: "Share what you have", text: "Collection points add blankets and jackets that are ready to go." },
    { number: "02", title: "Post what is needed", text: "Shelters tell the community what would help, and how urgently." },
    { number: "03", title: "Carry it the last mile", text: "Volunteers claim nearby pickups and confirm each handoff." },
];

export default function Landing() {
    return (
        <main className="min-h-dvh overflow-hidden bg-frost">
            <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
                <Link to="/" className="flex items-center gap-3 font-display text-xl font-extrabold text-night" aria-label="Blanket Run home">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-night text-wool" aria-hidden="true">BR</span>
                    Blanket Run
                </Link>
                <nav aria-label="Main navigation" className="flex items-center gap-3">
                    <Link to="/impact" className="rounded-lg px-3 py-2 text-sm font-bold text-night hover:bg-white">Our impact</Link>
                    <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-bold text-night hover:bg-white">Sign in</Link>
                    <Link to="/register" className="hidden min-h-11 items-center justify-center rounded-lg bg-night px-4 text-sm font-bold text-white hover:bg-night-soft sm:inline-flex">Join the community</Link>
                    <Link to="/register" className="rounded-lg bg-wool px-3 py-2 text-sm font-bold text-night sm:hidden">Join</Link>
                </nav>
            </header>

            <section className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-8 sm:px-8 md:grid-cols-[1.05fr_.95fr] md:items-center md:pb-24 md:pt-14">
                <div className="relative z-10">
                    <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-[.16em] text-wool-dark ring-1 ring-line">
                        <span className="h-2 w-2 rounded-full bg-moss" /> Warmth, moved together
                    </p>
                    <h1 className="mt-6 max-w-2xl font-display text-5xl font-extrabold leading-[.98] tracking-tight text-night sm:text-6xl lg:text-7xl">
                        A warmer night is closer than you think.
                    </h1>
                    <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
                        Blanket Run brings donation points, shelters and local volunteers together to move blankets and jackets where they are needed tonight.
                    </p>
                    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                        <Link to="/register" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-night px-5 font-bold text-white hover:bg-night-soft">Get started <span aria-hidden="true">→</span></Link>
                        <Link to="/login" className="inline-flex min-h-12 items-center justify-center rounded-lg px-5 font-bold text-night ring-1 ring-line hover:bg-white">I already have an account</Link>
                    </div>
                    <p className="mt-5 text-sm text-muted">Choose your role when you join: collection point, shelter, or volunteer.</p>
                </div>

                <div className="relative mx-auto w-full max-w-lg" aria-label="A blanket moving from a donation point to a shelter with a volunteer">
                    <div className="absolute -inset-6 rounded-[2.5rem] bg-wool/20 blur-2xl" />
                    <div className="relative rounded-[2rem] bg-night p-5 text-white shadow-xl sm:p-8">
                        <div className="flex items-center justify-between border-b border-white/15 pb-5">
                            <div><p className="text-sm font-bold text-white/60">Tonight, together</p><p className="mt-1 text-xl font-extrabold">One simple chain of care</p></div>
                            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-wool text-2xl text-night" aria-hidden="true">✳</span>
                        </div>
                        <div className="relative mt-7 space-y-5">
                            <div className="absolute bottom-8 left-5 top-8 border-l-2 border-dashed border-white/25" />
                            {[["01", "Donation point", "Blankets ready to share", "bg-wool text-night"], ["02", "Local volunteer", "A nearby pickup is claimed", "bg-sky text-night"], ["03", "Shelter", "A warm handoff, confirmed", "bg-madder text-white"]].map(([n, title, desc, color]) => (
                                <div key={n} className="relative flex items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur-sm">
                                    <span className={`z-10 grid h-11 w-11 shrink-0 place-items-center rounded-xl font-extrabold ${color}`}>{n}</span>
                                    <div><h2 className="font-bold">{title}</h2><p className="mt-0.5 text-sm text-white/65">{desc}</p></div>
                                    <span className="ml-auto text-xl text-wool" aria-hidden="true">→</span>
                                </div>
                            ))}
                        </div>
                        <p className="mt-6 text-center text-sm text-white/60">A clear handoff at every step.</p>
                    </div>
                </div>
            </section>

            <section className="border-y border-line bg-white">
                <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 md:py-16">
                    <div className="max-w-2xl"><p className="text-sm font-bold uppercase tracking-[.16em] text-wool-dark">How it works</p><h2 className="mt-3 font-display text-3xl font-extrabold text-night sm:text-4xl">Three people. One warmer community.</h2></div>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {steps.map((step) => <article key={step.number} className="rounded-2xl bg-frost p-5 sm:p-6"><p className="font-display text-3xl font-extrabold text-wool-dark">{step.number}</p><h3 className="mt-4 text-xl font-bold text-night">{step.title}</h3><p className="mt-2 leading-relaxed text-muted">{step.text}</p></article>)}
                    </div>
                </div>
            </section>

            <footer className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-7 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
                <p>Blanket Run <span aria-hidden="true">·</span> Neighbors helping neighbors stay warm.</p>
                <Link to="/register" className="font-bold text-night underline underline-offset-4">Be part of the next handoff</Link>
            </footer>
        </main>
    );
}