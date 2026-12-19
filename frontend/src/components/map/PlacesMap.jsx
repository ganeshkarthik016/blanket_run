import { MapContainer, TileLayer, Circle, CircleMarker, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { useLanguage } from "../../context/LanguageContext.jsx";
import { useEffect } from "react";

// Collection points are drawn as big dots and shelters as smaller dots on top,
// so a shelter at the same spot as a collection point is still visible (red inside brown)
const KIND = {
    provider: { color: "#9a7414", radius: 12, layer: 0 },
    shelter: { color: "#b8432f", radius: 7, layer: 1 },
    volunteer: { color: "#7fa6d6", radius: 8, layer: 2 },
    me: { color: "#1d2747", radius: 7, layer: 3 },
};

// Fit the view to the places on the map. Only re-fits when `fitKey` changes, so a moving "me" dot
// or a click on the map doesn't keep yanking the view around.
function Fit({ points, fitKey }) {
    const { t } = useLanguage();
    const map = useMap();
    useEffect(() => {
        const controls = map.zoomControl?.getContainer();
        for (const direction of ["in", "out"]) {
            const button = controls?.querySelector(".leaflet-control-zoom-" + direction);
            if (button) {
                button.title = t("map." + direction);
                button.setAttribute("aria-label", button.title);
            }
        }
    }, [map, t]);
    // "me" counts once (when it first appears), not every time it moves
    const key = fitKey ?? points.map((p) => (p.kind === "me" ? "me" : p.id)).join("|");

    useEffect(() => {
        if (points.length === 1) map.setView([points[0].lat, points[0].lng], 14);
        else if (points.length > 1) map.fitBounds(points.map((p) => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, map]);
    return null;
}

// points: [{ id, lat, lng, kind, label, onClick? }]. route: [[lat, lng], ...] drawn as a dashed line
function PickPoint({ onPick }) {
    useMapEvents({ click: ({ latlng }) => onPick(latlng.lat, latlng.lng) });
    return null;
}

// circle (optional): { lat, lng, km } drawn as a light ring, e.g. how far a volunteer will travel
export default function PlacesMap({ points, route, onPick, fitKey, circle, className = "h-64" }) {
    const unique = new Map(points.map((p) => [p.id, p]));
    const shown = [...unique.values()]
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        .sort((a, b) => KIND[a.kind].layer - KIND[b.kind].layer);
    const center = shown[0] ? [shown[0].lat, shown[0].lng] : [23.1745, 79.95];

    return (
        <div className={`overflow-hidden rounded-xl ring-1 ring-line ${className}`}>
            <MapContainer center={center} zoom={13} className="h-full w-full" scrollWheelZoom={false}>
                {onPick && <PickPoint onPick={onPick} />}
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {circle && Number.isFinite(circle.lat) && (
                    <Circle
                        center={[circle.lat, circle.lng]}
                        radius={circle.km * 1000}
                        pathOptions={{ color: "#1d2747", weight: 1, dashArray: "4 6", fillColor: "#7fa6d6", fillOpacity: 0.08 }}
                    />
                )}
                {route && <Polyline positions={route} pathOptions={{ color: "#1d2747", weight: 3, dashArray: "6 8" }} />}
                {shown.map((p) => (
                    <CircleMarker
                        key={p.id}
                        center={[p.lat, p.lng]}
                        radius={KIND[p.kind].radius}
                        pathOptions={{ color: "#fff", weight: 2, fillColor: KIND[p.kind].color, fillOpacity: 1 }}
                        eventHandlers={p.onClick ? { click: p.onClick } : undefined}
                    >
                        <Tooltip>{p.label}</Tooltip>
                    </CircleMarker>
                ))}
                <Fit points={shown} fitKey={fitKey} />
            </MapContainer>
        </div>
    );
}