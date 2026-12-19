import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import { claimService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import PlacesMap from "../map/PlacesMap.jsx";

export default function LiveTrip({ claim, shelter }) {
    const { t } = useLanguage();
    const [show, setShow] = useState(false);
    const { data, error } = useLive(() => claimService.track(claim.claimId), {
        deps: [claim.claimId], pollMs: 10000, onlinePollMs: 30000,
    });
    if (error || !data?.live) return <span className="text-muted"> · {t("live.unavailable")}</span>;
    return (
        <div className="w-full text-sm">
            {t("live.distance", { km: data.kmToShelter, minutes: data.etaMin })}
            <button className="ml-2 font-bold underline" aria-expanded={show} onClick={() => setShow(!show)}>
                {show ? t("live.hide") : t("live.show")}
            </button>
            {show && <PlacesMap points={[
                { id: "trip", kind: "volunteer", label: t("common.volunteer"), lat: data.lat, lng: data.lng },
                { id: "destination", kind: "shelter", label: t("common.shelter"), lat: shelter?.lat, lng: shelter?.lng },
            ]} />}
        </div>
    );
}
