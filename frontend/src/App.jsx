import { LanguageProvider, useLanguage } from "./context/LanguageContext.jsx";
import { HashRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { SocketProvider } from "./context/SocketContext.jsx";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import Login from "./pages/auth/Login.jsx";
import Landing from "./pages/Landing.jsx";
import Impact from "./pages/Impact.jsx";
import { OnboardingProvider } from "./context/OnboardingContext.jsx";
import { lazy, Suspense } from "react";
import conf from "./conf/conf.js";

const VolunteerHome = lazy(() => import("./pages/volunteer/VolunteerHome.jsx"));
const ShelterHome = lazy(() => import("./pages/shelter/ShelterHome.jsx"));
const ProviderHome = lazy(() => import("./pages/provider/ProviderHome.jsx"));
const RaceTest = lazy(() => import("./pages/RaceTest.jsx"));
const LocationSetup = lazy(() => import("./pages/auth/LocationSetup.jsx"));

const dashboards = {
    volunteer: VolunteerHome,
    shelter: ShelterHome,
    provider: ProviderHome,
};

function PublicRoute() {
    const { user } = useAuth();
    return user ? <Navigate to={`/${user.role}`} replace /> : <Outlet />;
}

function PrivateRoute() {
    const { user } = useAuth();
    if (!user) return <Navigate to="/login" replace />;
    const organization = user.role === "shelter" || user.role === "provider";
    const hasPin = Number.isFinite(user.lat) && Number.isFinite(user.lng);
    if (organization && !hasPin) return <LocationSetup />;
    return <SocketProvider enabled><Outlet /></SocketProvider>;
}

function AppRoutes() {
    const { t } = useLanguage();
    const { user, loading, logout } = useAuth();
    if (loading) return <p className="p-8 text-muted">{t("common.loading")}</p>;
    if (user && !Object.hasOwn(dashboards, user.role)) {
        return <div role="alert">{t("common.unsupported")} <button onClick={logout}>{t("common.signOut")}</button></div>;
    }

    return (
        <Routes>
            <Route path="/" element={user ? <Navigate to={`/${user.role}`} replace /> : <Landing />} />
            <Route path="/impact" element={<Impact />} />
            <Route element={<PublicRoute />}>
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Login />} />
            </Route>
            <Route element={<PrivateRoute />}>
                {Object.entries(dashboards).map(([role, Dashboard]) => (
                    <Route key={role} path={`/${role}`} element={
                        user?.role === role ? <Dashboard /> : <Navigate to={`/${user?.role}`} replace />
                    } />
                ))}
                <Route path="/location" element={<LocationSetup />} />
                {conf.demoMode && <Route path="/race" element={<RaceTest />} />}
            </Route>
            <Route path="*" element={<Navigate to={user ? `/${user.role}` : "/login"} replace />} />
        </Routes>
    );
}

export default function App() {
    return <LanguageProvider><LocalizedApp /></LanguageProvider>;
}

function LocalizedApp() {
    const { t } = useLanguage();
    return (
        <ToastProvider>
            <AuthProvider>
                {/* Hash routes (/#/volunteer): the host only serves index.html, so reloading any page works */}
                <HashRouter>
                    <OnboardingProvider>
                    <Suspense fallback={<p className="p-8 text-muted">{t("common.loading")}</p>}>
                        <AppRoutes />
                    </Suspense>
                    </OnboardingProvider>
                </HashRouter>
            </AuthProvider>
        </ToastProvider>
    );
}