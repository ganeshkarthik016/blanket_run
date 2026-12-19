import { CLAIM_STATUS, NEED_STATUS, URGENCY } from "../constants.js";
import { Bundle, Need, Claim } from "../models/index.js";
import { checkIntegrity } from "./board.service.js";

// Public impact numbers: counts only, never names or locations.

const CACHE_MS = 60_000;
let cache = null;

const minutesBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000;

// Pure, so it can be tested without a database
const computeStats = ({ claims, bundles, needs, integrity }) => {
    const delivered = claims.filter((claim) => claim.status === CLAIM_STATUS.DELIVERED);
    const itemOf = Object.fromEntries(bundles.map((bundle) => [bundle.bundleId, bundle.itemType]));

    const count = (itemType) =>
        delivered.filter((claim) => itemOf[claim.bundleId] === itemType).reduce((sum, claim) => sum + claim.qty, 0);

    const times = delivered
        .map((claim) => minutesBetween(claim.pickedUpAt, claim.deliveredAt))
        .filter((minutes) => Number.isFinite(minutes) && minutes >= 0);

    return {
        blanketsDelivered: count("blanket"),
        jacketsDelivered: count("jacket"),
        deliveries: delivered.length,
        sheltersHelped: new Set(delivered.map((claim) => claim.shelterId)).size,
        volunteersActive: new Set(delivered.map((claim) => claim.volunteerId)).size,
        avgDeliveryMin: times.length ? Math.round(times.reduce((sum, minutes) => sum + minutes, 0) / times.length) : null,
        urgentOpen: needs.filter((need) => need.status === NEED_STATUS.OPEN && need.urgency === URGENCY.URGENT).length,
        stockMismatches: integrity.broken.length + integrity.mismatches.length,
        updatedAt: new Date().toISOString(),
    };
};

const getStats = async () => {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.stats;

    const [claims, bundles, needs, integrity] = await Promise.all([Claim.find(), Bundle.find(), Need.find(), checkIntegrity()]);
    const stats = computeStats({ claims, bundles, needs, integrity });

    cache = { at: Date.now(), stats };
    return stats;
};

export { computeStats, getStats };