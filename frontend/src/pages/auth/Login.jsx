import LanguageSwitch from "../../components/ui/LanguageSwitch.jsx";
import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { signIn, signUp, confirmSignUp, resendSignUpCode, resetPassword, confirmResetPassword, signOut } from "aws-amplify/auth";
import { useAuth } from "../../context/AuthContext.jsx";
import { isDevAuth } from "../../auth/session.js";
import Button from "../../components/ui/Button.jsx";
import { Field, Select, inputClass } from "../../components/ui/Field.jsx";

// Same users as backend/scripts/seed.js and src/mocks/data.js
const DEMO_USERS = [
    { id: "vol_1:volunteer", name: "Arjun Rao", role: "common.volunteer", note: "login.nearby" },
    { id: "vol_2:volunteer", name: "Riya Sen", role: "common.volunteer", note: "login.race" },
    { id: "shel_1:shelter", name: "Hope Night Shelter", role: "common.shelter", note: "login.post" },
    { id: "shel_2:shelter", name: "St. Mary's Shelter", role: "common.shelter", note: "login.other" },
    { id: "prov_1:provider", name: "Napier Town Collection Point", role: "common.provider", note: "login.donate" },
];

const ROLE_OPTIONS = [
    ["volunteer", "login.volunteer"],
    ["shelter", "login.shelter"],
    ["provider", "login.provider"],
];

function DemoPicker() {
    const { t } = useLanguage();
    const { loginAs } = useAuth();

    return (
        <>
            <p className="mt-2 text-muted">{t("login.demo")}</p>
            <ul className="mt-6 divide-y divide-line overflow-hidden rounded-xl bg-white ring-1 ring-line">
                {DEMO_USERS.map((u) => (
                    <li key={u.id}>
                        <button onClick={() => loginAs(u.id)} className="flex w-full items-center gap-4 px-4 py-4 text-left hover:bg-frost">
                            <span className="flex-1">
                                <span className="block font-bold">{u.name}</span>
                                <span className="block text-sm text-muted">{t(u.note)}</span>
                            </span>
                            <span className="rounded bg-frost px-2 py-1 text-xs font-bold text-muted">{t(u.role)}</span>
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
}

// Remembers a sign-up waiting for its email code, so a reload goes back to the code screen
const PENDING_KEY = "br-pending-signup";
const getPending = () => sessionStorage.getItem(PENDING_KEY) || "";
const setPending = (email) => (email ? sessionStorage.setItem(PENDING_KEY, email) : sessionStorage.removeItem(PENDING_KEY));

const COGNITO_TEXT = {
    CodeMismatchException: "login.wrong",
    ExpiredCodeException: "login.expired",
    LimitExceededException: "login.attempts",
    TooManyFailedAttemptsException: "login.attempts",
    NotAuthorizedException: "login.credentials",
    UserNotFoundException: "login.notFound",
    InvalidPasswordException: "login.policy",
};
const cognitoError = (err) => ({ key: COGNITO_TEXT[err?.name] || "login.failed", detail: err?.message });

function CognitoForm() {
    const { t, lang } = useLanguage();
    const { refresh } = useAuth();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const pending = getPending();
    const [mode, setMode] = useState(pending ? "confirm" : pathname === "/register" ? "signUp" : "signIn");
    const [form, setForm] = useState({ name: "", email: pending, password: "", role: "volunteer", code: "" });
    const [error, setError] = useState("");
    const [note, setNote] = useState(pending ? { key: "login.pending", email: pending } : "");
    const [busy, setBusy] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const set = (key) => (e) => setForm({ ...form, [key]: e.target ? e.target.value : e });

    const switchMode = (next, message = "") => {
        setError("");
        setNote(message);
        setForm((current) => ({ ...current, password: next === "confirm" ? current.password : "", code: "" }));
        setMode(next);
        if (next === "signUp") navigate("/register", { replace: true });
        if (next === "signIn") navigate("/login", { replace: true });
    };

    // Unconfirmed account: send a fresh code and show the code screen
    const startConfirm = async (email, message) => {
        await resendSignUpCode({ username: email });
        setPending(email);
        switchMode("confirm", message);
    };

    const signInNow = async () => {
        const { nextStep } = await signIn({ username: form.email, password: form.password });
        if (nextStep?.signInStep === "CONFIRM_SIGN_UP") {
            await startConfirm(form.email, { key: "login.unconfirmed", email: form.email });
            return;
        }
        setPending("");
        if (!(await refresh())) {
            await signOut();
            switchMode("signIn");
            setError({ key: "login.loadFailed" });
        }
    };

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            if (mode === "reset") {
                await resetPassword({ username: form.email });
                switchMode("newPassword", { key: "login.sent", email: form.email });
            } else if (mode === "newPassword") {
                await confirmResetPassword({ username: form.email, confirmationCode: form.code, newPassword: form.password });
                switchMode("signIn", { key: "login.changed" });
            } else if (mode === "signUp") {
                try {
                    await signUp({
                        username: form.email,
                        password: form.password,
                        options: { userAttributes: { email: form.email, name: form.name, "custom:role": form.role } },
                    });
                    setPending(form.email);
                    switchMode("confirm", { key: "login.sent", email: form.email });
                } catch (err) {
                    if (err.name !== "UsernameExistsException") throw err;
                    // Same email again: either a sign-up that never got its code, or a finished account
                    try {
                        await startConfirm(form.email, { key: "login.started", email: form.email });
                    } catch {
                        switchMode("signIn", { key: "login.exists" });
                    }
                }
            } else if (mode === "confirm") {
                await confirmSignUp({ username: form.email, confirmationCode: form.code.trim() });
                setPending("");
                if (form.password) await signInNow();
                else switchMode("signIn", { key: "login.confirmed" });
            } else {
                await signInNow();
            }
        } catch (err) {
            if (err.name === "UserNotConfirmedException") {
                await startConfirm(form.email, { key: "login.unconfirmed", email: form.email }).catch(() => {});
            } else {
                setError(cognitoError(err));
                if (mode === "confirm") setForm((current) => ({ ...current, code: "" }));
            }
        } finally {
            setBusy(false);
        }
    };

    const resend = async () => {
        setBusy(true);
        setError("");
        try {
            await resendSignUpCode({ username: form.email });
            setNote({ key: "login.resent", email: form.email });
        } catch (err) {
            setError(cognitoError(err));
        } finally {
            setBusy(false);
        }
    };

    const differentEmail = () => {
        setPending("");
        setForm((current) => ({ ...current, email: "", password: "", code: "" }));
        switchMode("signUp");
    };

    const submitText = { signUp: t("login.create"), confirm: t("login.confirm"), signIn: t("common.signIn"), reset: t("login.emailReset"), newPassword: t("login.reset") }[mode];

    return (
        <form onSubmit={submit} className="mt-6 flex flex-col gap-4 rounded-xl bg-white p-5 ring-1 ring-line">
            {note && <p className="text-sm text-muted">{t(note.key, note)}</p>}
            {mode === "signUp" && (
                <>
                    <Field label={t("login.name")}>
                        <input className={inputClass} value={form.name} onChange={set("name")} required />
                    </Field>
                    <Field label={t("login.role")}>
                        <Select value={form.role} onChange={set("role")} options={ROLE_OPTIONS.map(([value, key]) => [value, t(key)])} />
                    </Field>
                </>
            )}
            {mode !== "confirm" && (
                <Field label={t("login.email")}>
                    <input type="email" readOnly={mode === "newPassword"} className={inputClass} value={form.email} onChange={set("email")} autoComplete="email" required />
                </Field>
            )}
            {mode !== "confirm" && mode !== "reset" && (
                <Field label={mode === "newPassword" ? t("login.newPassword") : t("login.password")}>
                    <span className="relative block">
                        <input
                            type={showPassword ? "text" : "password"}
                            className={`${inputClass} w-full pr-20`}
                            value={form.password}
                            onChange={set("password")}
                            autoComplete={mode === "signIn" ? "current-password" : "new-password"}
                            minLength={8}
                            required
                        />
                        <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute inset-y-0 right-3 text-sm font-bold text-night underline" aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}>
                            {showPassword ? t("login.hide") : t("login.show")}
                        </button>
                    </span>
                </Field>
            )}
            {(mode === "confirm" || mode === "newPassword") && (
                <Field label={t("login.code", { email: form.email })}>
                    <input className={inputClass} value={form.code} onChange={set("code")} inputMode="numeric" autoComplete="one-time-code" required />
                </Field>
            )}
            {error && <p role="alert" className="text-sm font-bold text-madder">{lang === "en" && error.key === "login.failed" && error.detail ? error.detail : t(error.key)}</p>}
            <Button type="submit" busy={busy}>
                {submitText}
            </Button>
            {mode === "confirm" && (
                <div className="flex flex-wrap justify-between gap-2 text-sm font-bold text-night">
                    <button type="button" disabled={busy} onClick={resend} className="underline">
                        {t("login.resend")}
                    </button>
                    <button type="button" disabled={busy} onClick={differentEmail} className="underline">
                        {t("login.different")}
                    </button>
                </div>
            )}
            {mode === "signIn" && <button type="button" disabled={busy} onClick={() => switchMode("reset")}>{t("login.forgot")}</button>}
            {mode !== "confirm" && (
                <button type="button" disabled={busy} onClick={() => switchMode(mode === "signIn" ? "signUp" : "signIn")} className="text-sm font-bold text-night underline">
                    {mode === "signIn" ? t("login.register") : t("login.return")}
                </button>
            )}
        </form>
    );
}

export default function Login() {
    const { t } = useLanguage();
    return (
        <div className="grid min-h-dvh bg-frost lg:grid-cols-[1.05fr_.95fr]">
            <aside className="relative flex min-h-[30vh] flex-col justify-between overflow-hidden bg-night px-6 py-7 text-white sm:px-10 lg:min-h-dvh lg:px-14 lg:py-12">
                <Link to="/" className="relative z-10 flex items-center gap-3 font-display text-xl font-extrabold"><span className="grid h-10 w-10 place-items-center rounded-xl bg-wool text-night">BR</span>Blanket Run</Link>
                <div className="relative z-10 my-10 max-w-xl lg:my-0">
                    <p className="text-sm font-bold uppercase tracking-[.18em] text-wool">{t("login.tag")}</p>
                    <h1 className="mt-4 font-display text-4xl font-extrabold leading-tight sm:text-5xl">{t("login.heading")}</h1>
                    <p className="mt-4 max-w-lg leading-relaxed text-white/70">{t("login.description")}</p>
                    <div className="mt-7 hidden h-2 max-w-sm overflow-hidden rounded-full sm:flex" aria-hidden="true"><span className="flex-[5] bg-wool" /><span className="flex-1 bg-madder" /><span className="flex-[2] bg-sky" /><span className="flex-1 bg-madder" /><span className="flex-[5] bg-wool" /></div>
                </div>
                <p className="relative z-10 hidden text-sm text-white/50 lg:block">{t("common.community")}</p>
                <div className="absolute -bottom-28 -right-24 h-80 w-80 rounded-full border-[40px] border-white/5" aria-hidden="true" />
            </aside>
            <main className="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-12">
                <div className="w-full max-w-md">
                    <div className="flex flex-wrap items-center justify-between gap-2"><Link to="/" className="text-sm font-bold text-muted hover:text-night">{t("login.home")}</Link><LanguageSwitch /></div>
                    <section className="mt-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-line sm:p-8">
                        <p className="text-sm font-bold uppercase tracking-[.14em] text-wool-dark">{t("login.account")}</p>
                        <h2 className="mt-2 font-display text-3xl font-extrabold text-night">{t("login.welcome")}</h2>
                        <p className="mt-2 text-sm text-muted">{t("login.help")}</p>
                        {isDevAuth() ? <DemoPicker /> : <CognitoForm />}
                    </section>
                </div>
            </main>
        </div>
    );
}
