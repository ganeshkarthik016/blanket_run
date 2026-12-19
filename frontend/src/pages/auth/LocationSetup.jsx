import { useState } from "react";
import { useNavigate } from "react-router-dom";
import PlacesMap from "../../components/map/PlacesMap.jsx";
import { Field, inputClass } from "../../components/ui/Field.jsx";
import Button from "../../components/ui/Button.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { meService } from "../../services/index.js";
import { errorText } from "../../utils/format.js";
import PageHeader from "../../components/ui/PageHeader.jsx";

export default function LocationSetup() {
    const { user, setUser, logout } = useAuth();
    const navigate = useNavigate();
    // Volunteers set an optional home area (homeLat/homeLng) for alerts; organisations set their pin (lat/lng)
    const volunteer = user.role === "volunteer";
    const [latKey, lngKey] = volunteer ? ["homeLat", "homeLng"] : ["lat", "lng"];
    const [lat, setLat] = useState(String(user[latKey] ?? ""));
    const [lng, setLng] = useState(String(user[lngKey] ?? ""));
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    // Re-centre the map only on open and after "Use current location", not on every click or keystroke
    const [fitKey, setFitKey] = useState(0);
    const editing = volunteer || (Number.isFinite(user.lat) && Number.isFinite(user.lng));
    const valid = lat !== "" && lng !== "" && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
    const point = { lat: Number(lat), lng: Number(lng) };
    const home = "/" + user.role;

    function pick(latitude, longitude) {
        setLat(latitude.toFixed(6));
        setLng(longitude.toFixed(6));
        setError("");
    }

    function locate() {
        setBusy("gps");
        navigator.geolocation.getCurrentPosition(({ coords }) => {
            pick(coords.latitude, coords.longitude);
            setFitKey((n) => n + 1);
            setBusy("");
        }, () => {
            setError("Location unavailable. Tap the map or enter coordinates below.");
            setBusy("");
        }, { timeout: 10000, enableHighAccuracy: true });
    }

    async function save(event) {
        event.preventDefault();
        if (!valid || busy) return;
        setBusy("save");
        try {
            const updated = await meService.update({ [latKey]: point.lat, [lngKey]: point.lng });
            setUser(current => current?.userId === user.userId ? { ...current, ...updated } : current);
            navigate(home, { replace: true });
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy("");
        }
    }

    return (
        <main className="mx-auto min-h-dvh max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
            {volunteer ? (
                <PageHeader eyebrow="Optional" title="Set your home area" description="We use it only to alert you about pickups near home. It is never shown to anyone, and your live location is still shared only while you carry a delivery." />
            ) : (
                <PageHeader eyebrow="One-time setup" title={`Set your ${user.role === "shelter" ? "shelter" : "collection point"} location`} description="Choose the entrance volunteers should use. The pin is shared with people coordinating pickups and applies to new posts." />
            )}
            <form onSubmit={save} className="grid gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line sm:p-6">
                {navigator.geolocation && <Button type="button" tone="quiet" disabled={!!busy} busy={busy === "gps"} onClick={locate}>Use current location</Button>}
                <p>{volunteer ? "A spot near home is enough; it doesn't need to be your exact address." : "Tap the map or enter coordinates to place the pin."}</p>
                <PlacesMap fitKey={`${fitKey}-${valid}`} onPick={busy ? undefined : pick} points={valid ? [{ ...point, id: user.userId, kind: volunteer ? "me" : user.role, label: volunteer ? "Home area" : user.name }] : []} />
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Latitude"><input className={inputClass} required disabled={!!busy} type="number" min="-90" max="90" step="any" value={lat} onChange={e => setLat(e.target.value)} /></Field>
                    <Field label="Longitude"><input className={inputClass} required disabled={!!busy} type="number" min="-180" max="180" step="any" value={lng} onChange={e => setLng(e.target.value)} /></Field>
                </div>
                {error && <p role="alert" className="text-madder">{error}</p>}
                <Button type="submit" disabled={!valid || !!busy} busy={busy === "save"}>Save location</Button>
                <Button type="button" tone="quiet" disabled={!!busy} onClick={editing ? () => navigate(home) : logout}>{editing ? "Cancel" : "Sign out"}</Button>
            </form>
        </main>
    );
}