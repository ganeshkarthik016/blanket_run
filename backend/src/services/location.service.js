import { canTrackTrip } from "../auth/tracking.js";
import { apiError } from "../utils/apiError.js";
import { haversineKm, roadKm, etaMin, hasPoint } from "../utils/geo.js";
import { LIMITS, ROLES, CLAIM_STATUS } from "../constants.js";
import { User } from "../models/user.model.js";
import { Claim } from "../models/claim.model.js";
import { Need } from "../models/need.model.js";
import { ddb, GetCommand, TransactWriteCommand, cancellationCodes, isTxCancelled } from "../utils/ddb.js";
import { pushToUsers } from "../utils/ws.js";

// All location reads and writes go through here, so the store can move to Redis GEO later.

const locationNotActive = () =>
    new apiError(409, "Location updates require an active picked-up delivery", "LOCATION_NOT_ACTIVE");

const persistDuringActiveClaim = async (userId, lat, lng, at) => {
    const attempted = new Set();

    // The volunteer can have multiple pickups. If one finishes between lookup and
    // commit, try the other active claim rather than stopping tracking prematurely.
    for (let refresh = 0; refresh < 2; refresh++) {
        const activeClaims = await Claim.find({ volunteerId: userId, status: CLAIM_STATUS.PICKED_UP });
        if (activeClaims.length === 0) break;

        for (const claim of activeClaims) {
            if (attempted.has(claim.claimId)) continue;
            attempted.add(claim.claimId);

            try {
                await ddb.send(new TransactWriteCommand({
                    TransactItems: [
                        {
                            ConditionCheck: {
                                TableName: Claim.tableName,
                                Key: { claimId: claim.claimId },
                                ConditionExpression: "#volunteer = :volunteer AND #status = :pickedUp",
                                ExpressionAttributeNames: { "#volunteer": "volunteerId", "#status": "status" },
                                ExpressionAttributeValues: { ":volunteer": userId, ":pickedUp": CLAIM_STATUS.PICKED_UP },
                            },
                        },
                        {
                            Update: {
                                TableName: User.tableName,
                                Key: { userId },
                                UpdateExpression: "SET #lastLat = :lat, #lastLng = :lng, #lastSeenAt = :at, #updatedAt = :at",
                                ConditionExpression: "attribute_exists(#userId) AND #role = :volunteer",
                                ExpressionAttributeNames: {
                                    "#userId": "userId", "#role": "role", "#lastLat": "lastLat",
                                    "#lastLng": "lastLng", "#lastSeenAt": "lastSeenAt", "#updatedAt": "updatedAt",
                                },
                                ExpressionAttributeValues: {
                                    ":volunteer": ROLES.VOLUNTEER, ":lat": lat, ":lng": lng, ":at": at,
                                },
                            },
                        },
                    ],
                }));
                return;
            } catch (error) {
                if (!isTxCancelled(error)) throw error;

                const reasons = cancellationCodes(error);
                if (reasons[1] === "ConditionalCheckFailed") {
                    const profile = await User.findById(userId);
                    if (!profile) throw new apiError(404, "Profile not created yet", "NOT_FOUND");
                    if (profile.role !== ROLES.VOLUNTEER) {
                        throw new apiError(403, "Only volunteers can share delivery locations", "FORBIDDEN");
                    }
                }

                // Use a strongly consistent primary-key read to distinguish a claim
                // that completed from unrelated transaction failures.
                const { Item: current } = await ddb.send(new GetCommand({
                    TableName: Claim.tableName,
                    Key: { claimId: claim.claimId },
                    ConsistentRead: true,
                }));
                if (current?.volunteerId !== userId || current?.status !== CLAIM_STATUS.PICKED_UP) continue;
                throw error;
            }
        }
    }

    throw locationNotActive();
};

const hasFreshLocation = (lastSeenAt, now = Date.now()) => {
    const seenAt = Date.parse(lastSeenAt);
    const age = now - seenAt;
    return Number.isFinite(seenAt) && age >= 0 && age <= LIMITS.LOCATION_STALE_MS;
};

const saveLocation = async (userId, lat, lng) => {
    const profile = await User.findById(userId);
    if (!profile) throw new apiError(404, "Profile not created yet", "NOT_FOUND");
    if (profile.role !== ROLES.VOLUNTEER) {
        throw new apiError(403, "Only volunteers can share delivery locations", "FORBIDDEN");
    }

    const at = new Date().toISOString();
    await persistDuringActiveClaim(userId, lat, lng, at);

    const location = { lat, lng, at };
    // Events are invalidations only; viewers must fetch the status-authorized
    // tracking endpoint, so a delayed WebSocket message cannot disclose coordinates.
    try {
        const currentClaims = await Claim.find({ volunteerId: userId, status: CLAIM_STATUS.PICKED_UP });
        await Promise.all(currentClaims.map(async ({ claimId, shelterId, providerId }) => {
            try {
                await pushToUsers([shelterId, providerId], { type: "location", claimId });
            } catch (error) {
                console.error("[location] push failed", claimId, error.name);
            }
        }));
    } catch (error) {
        console.error("[location] Could not refresh trip viewers", error.name);
    }
    return location;
};

// Where to alert a volunteer from: a fresh live position (from a recent delivery), else their home area.
// The home area is set on purpose by the volunteer, so it doesn't go stale.
const alertPosition = (volunteer) => {
    if (hasFreshLocation(volunteer.lastSeenAt) && Number.isFinite(volunteer.lastLat) && Number.isFinite(volunteer.lastLng)) {
        return { lat: volunteer.lastLat, lng: volunteer.lastLng };
    }
    if (Number.isFinite(volunteer.homeLat) && Number.isFinite(volunteer.homeLng)) {
        return { lat: volunteer.homeLat, lng: volunteer.homeLng };
    }
    return null;
};

const findNearby = async (point, km) => {
    const volunteers = await User.find({ role: ROLES.VOLUNTEER });

    return volunteers
        .map((volunteer) => {
            const position = alertPosition(volunteer);
            return position ? { volunteer, km: haversineKm(point, position) } : null;
        })
        // A volunteer who set how far they travel is reached by their own limit (road km), others by `km`
        .filter((entry) => {
            if (!entry) return false;
            const { travelKm } = entry.volunteer;
            return Number.isFinite(travelKm) ? entry.km * 1.4 <= travelKm : entry.km <= km;
        })
        .sort((a, b) => a.km - b.km)
        .map((entry) => entry.volunteer);
};

const trackTrip = async (userId, claimId, role) => {
    const { Item: claim } = await ddb.send(new GetCommand({
        TableName: Claim.tableName,
        Key: { claimId },
        ConsistentRead: true,
    }));
    if (!claim) {
        throw new apiError(404, "Claim not found", "NOT_FOUND");
    }
    if (!canTrackTrip(userId, role, claim)) {
        throw new apiError(403, "Not your trip", "FORBIDDEN");
    }
    if (claim.status !== CLAIM_STATUS.PICKED_UP) {
        return { claimId, status: claim.status, live: false };
    }

    const [volunteer, need] = await Promise.all([User.findById(claim.volunteerId), Need.findById(claim.needId)]);
    const position = { lat: volunteer?.lastLat, lng: volunteer?.lastLng };
    if (!hasPoint(position)) {
        return { claimId, status: claim.status, live: false };
    }

    return {
        claimId,
        status: claim.status,
        live: hasFreshLocation(volunteer.lastSeenAt),
        ...position,
        lastSeenAt: volunteer.lastSeenAt,
        kmToShelter: +roadKm(position, need).toFixed(1),
        etaMin: etaMin(position, need),
    };
};

export { saveLocation, findNearby, trackTrip };