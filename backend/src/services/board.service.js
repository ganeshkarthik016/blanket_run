import { tonightLow } from "./weather.service.js";
import { URGENCY_RANK, ROLES, NEED_STATUS, CLAIM_STATUS } from "../constants.js";
import { roadKm, etaMin, hasPoint, haversineKm, roadRoute, routeKey, cachedRoute } from "../utils/geo.js";
import { Bundle } from "../models/bundle.model.js";
import { Need } from "../models/need.model.js";
import { Claim } from "../models/claim.model.js";

const ROUTE_LIMIT = 3;

// Match: same itemKey, bundle has stock, need has room.
// Rank: urgency -> oldest need -> donor-to-shelter km + volunteer-to-donor km.
// Amount: min(bundle.available, need.qtyOpen)
const buildSuggestions = async (needs, bundles, volunteerAt, forecast) => {
    const bundlesByItem = new Map();
    for (const bundle of bundles) {
        if (bundle.available <= 0) continue;
        if (!bundlesByItem.has(bundle.itemKey)) bundlesByItem.set(bundle.itemKey, []);
        bundlesByItem.get(bundle.itemKey).push(bundle);
    }

    const matches = [];
    const pairs = new Map();
    for (const need of needs) {
        if (need.status !== NEED_STATUS.OPEN || need.qtyOpen <= 0) continue;

        for (const bundle of bundlesByItem.get(need.itemKey) || []) {
            const key = routeKey(bundle, need);
            if (!pairs.has(key)) {
                pairs.set(key, { bundle, need, straightKm: haversineKm(bundle, need), route: cachedRoute(key) });
            }
            matches.push({ bundle, need, pair: pairs.get(key) });
        }
    }

    // Cap the shortlist before checking the cache so polling never expands it.
    // Retain cached values for pairs that have moved outside the shortlist.
    const nearest = [...pairs.values()]
        .filter(pair => pair.straightKm > 0)
        .sort((a, b) => a.straightKm - b.straightKm)
        .slice(0, ROUTE_LIMIT);
    const lows = new Map();
    const shelters = new Map(matches.map(({ need }) => [need.shelterId, need]));
    const forecasts = Promise.all([...shelters].map(async ([id, need]) => {
        if (!forecast) return;
        try {
            const low = await forecast(need);
            if (Number.isFinite(low)) lows.set(id, low);
        } catch {
            // Weather is optional.
        }
    }));
    await Promise.all(nearest.map(async pair => {
        pair.route ??= await roadRoute(pair.bundle, pair.need, { cacheable: true });
    }));
    await forecasts;
    const suggestions = matches.map(({ bundle, need, pair }) => {
        // The moving pickup leg stays local. ETA includes both legs via the donor.
        const toDonorKm = hasPoint(volunteerAt) ? roadKm(volunteerAt, bundle) : null;
        const low = lows.get(need.shelterId);
        const pickupMinutes = toDonorKm === null ? 0 : etaMin(volunteerAt, bundle);
        return {
            bundle,
            need: need.toPublic(),
            priorityRank: Math.max(0, URGENCY_RANK[need.urgency] - (low <= 10 ? 1 : 0)),
            priorityReason: low === undefined ? need.urgency + " urgency reported by shelter" : `Falls to ${Math.round(low)}°C tonight`,
            maxQty: Math.min(bundle.available, need.qtyOpen),
            tripKm: +(pair.route?.km ?? roadKm(bundle, need)).toFixed(1),
            toDonorKm: toDonorKm === null ? null : +toDonorKm.toFixed(1),
            etaMin: pickupMinutes + (pair.route?.minutes ?? etaMin(bundle, need)),
        };
    });

    suggestions.sort(
        (a, b) =>
            a.priorityRank - b.priorityRank ||
            a.need.createdAt.localeCompare(b.need.createdAt) ||
            a.tripKm + (a.toDonorKm ?? 0) - (b.tripKm + (b.toDonorKm ?? 0))
    );
    return suggestions;
};

// maxKm is the volunteer's straight-line pickup radius. tripKm describes the
// separate pickup-to-shelter leg and must not affect this preference.
const withinPickupReach = (suggestion, maxKm, volunteerAt) =>
    hasPoint(volunteerAt) && hasPoint(suggestion.bundle)
        ? haversineKm(volunteerAt, suggestion.bundle) <= maxKm
        : !hasPoint(volunteerAt);

const buildBoard = async (user, at = {}) => {
    const needs = await Need.findOpen();
    const itemKeys = [...new Set(needs.map((need) => need.itemKey))];
    const bundles = (await Promise.all(itemKeys.map((itemKey) => Bundle.findAvailable(itemKey)))).flat();

    const all = user.role === ROLES.VOLUNTEER
        ? await buildSuggestions(needs, bundles, hasPoint(at) ? at : null, process.env.ENABLE_WEATHER === "false" ? undefined : tonightLow)
        : [];
    const suggestions = at.maxKm && hasPoint(at)
        ? all.filter((suggestion) => withinPickupReach(suggestion, at.maxKm, at))
        : all;

    return {
        needs: needs.map((need) => need.toPublic()),
        bundles,
        suggestions,
        tooFar: all.length - suggestions.length,
    };
};

// Read-only. 1) every bundle's buckets add up to its total.
// 2) the bundles and needs agree with the claims: reserved = CLAIMED, inTransit = PICKED_UP + RETURNING,
//    a need's qtyCommitted = its CLAIMED + PICKED_UP claims.
const checkIntegrity = async () => {
    const [bundles, needs, claims] = await Promise.all([Bundle.find(), Need.find(), Claim.find()]);

    const broken = bundles
        .filter((bundle) => !bundle.isBalanced())
        .map((bundle) => ({ bundleId: bundle.bundleId, total: bundle.total, sum: bundle.bucketSum() }));

    const sumOf = (list) => list.reduce((sum, claim) => sum + claim.qty, 0);
    const mismatches = [];

    for (const bundle of bundles) {
        const mine = claims.filter((claim) => claim.bundleId === bundle.bundleId);
        const reserved = sumOf(mine.filter((claim) => claim.status === CLAIM_STATUS.CLAIMED));
        const inTransit = sumOf(
            mine.filter((claim) => [CLAIM_STATUS.PICKED_UP, CLAIM_STATUS.RETURNING].includes(claim.status))
        );
        if (reserved !== bundle.reserved || inTransit !== bundle.inTransit) {
            mismatches.push({ bundleId: bundle.bundleId, reserved: [bundle.reserved, reserved], inTransit: [bundle.inTransit, inTransit] });
        }
    }

    for (const need of needs) {
        const committed = sumOf(
            claims.filter(
                (claim) =>
                    claim.needId === need.needId && [CLAIM_STATUS.CLAIMED, CLAIM_STATUS.PICKED_UP].includes(claim.status)
            )
        );
        if (committed !== need.qtyCommitted) {
            mismatches.push({ needId: need.needId, qtyCommitted: [need.qtyCommitted, committed] });
        }
    }

    const totals = { total: 0, available: 0, reserved: 0, inTransit: 0, delivered: 0, adjusted: 0 };
    for (const bundle of bundles) {
        for (const key of Object.keys(totals)) totals[key] += bundle[key] || 0;
    }

    if (broken.length || mismatches.length) console.error("[integrity]", JSON.stringify({ broken, mismatches }));
    return { ok: !broken.length && !mismatches.length, bundles: bundles.length, broken, mismatches, totals };
};

export { buildSuggestions, buildBoard, checkIntegrity, withinPickupReach };
