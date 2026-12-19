import { ddb, TransactWriteCommand, isTxCancelled, cancellationCodes } from "../utils/ddb.js";
import { LIMITS, NOTIFICATION_TYPES } from "../constants.js";
import { User } from "../models/user.model.js";
import { Bundle } from "../models/bundle.model.js";
import { Need } from "../models/need.model.js";
import { Notification } from "../models/notification.model.js";
import { pushToUser, pushToUsers, pushToAll } from "../utils/ws.js";
import { sendEmail } from "../utils/mailer.js";
import { findNearby } from "./location.service.js";
import { roadKm } from "../utils/geo.js";

// Runs after a transaction commits and never throws: a failed ping must not fail a claim.
// One notification = bell row (always) + WebSocket push (if online) + email (key events only).

const deliverNotification = async (notification, email) => {
    const { userId, title, message } = notification;
    try {
        await pushToUser(userId, { type: "notification", notification });

        if (email) {
            const user = await User.findById(userId);
            await sendEmail({ to: user?.email, subject: `Blanket Run: ${title}`, text: message });
        }
        return notification;
    } catch (error) {
        console.error("Failed to send notification:", error);
    }
};

const sendNotification = async (userId, { email = false, ...fields }) => {
    try {
        const notification = await Notification.create({ userId, ...fields });
        return deliverNotification(notification, email);
    } catch (error) {
        console.error("Failed to create notification:", error);
    }
};

const notifyBoardChanged = async (refs = {}) => {
    try {
        return await pushToAll({ type: "board.changed", ...refs });
    } catch (error) {
        console.error("Failed to notify board change:", error?.message);
        return 0;
    }
};

// Persist the bell row and deduplication marker together, even when two bundles arrive concurrently.
const savePickup = async (needId, userId, fields) => {
    const row = new Notification({ ...fields, needId, userId });
    const put = await row.toTxPut();
    const update = {
        Update: {
            TableName: Need.tableName,
            Key: { needId },
            UpdateExpression: "SET notifiedVolunteerIds = list_append(if_not_exists(notifiedVolunteerIds, :empty), :ids)",
            ConditionExpression: "attribute_exists(needId) AND NOT contains(notifiedVolunteerIds, :id)",
            ExpressionAttributeValues: { ":empty": [], ":ids": [userId], ":id": userId },
        },
    };
    try {
        await ddb.send(new TransactWriteCommand({ TransactItems: [update, put] }));
        return row;
    } catch (error) {
        if (isTxCancelled(error) && cancellationCodes(error)[0] === "ConditionalCheckFailed") return null;
        throw error;
    }
};

const pingNearbyVolunteers = async (bundle, { email = false, ...fields }, need) => {
    let volunteers = await findNearby(bundle, LIMITS.NEARBY_KM);
    if (volunteers.length < LIMITS.NEARBY_MIN_VOLUNTEERS) {
        volunteers = await findNearby(bundle, LIMITS.NEARBY_FALLBACK_KM);
    }
    const seen = new Set(need.notifiedVolunteerIds);
    const pinged = [];
    // Serialize updates to the same need to avoid transaction conflicts between volunteers.
    const tripKm = roadKm(bundle, need);
    for (const { userId, activeClaims, travelKm } of volunteers) {
        if (activeClaims >= LIMITS.MAX_ACTIVE_CLAIMS || seen.has(userId)) continue;
        // Pickup -> shelter longer than this volunteer said they'd go
        if (Number.isFinite(travelKm) && tripKm > travelKm) continue;
        try {
            const row = await savePickup(need.needId, userId, fields);
            if (!row) continue;
            seen.add(userId);
            pinged.push(userId);
            await deliverNotification(row, email);
        } catch (error) {
            console.error("Failed to save pickup notification:", error);
        }
    }
    return pinged;
};

const notifyNewStock = async (bundle) => {
    try {
        const needs = await Need.findOpenByItem(bundle.itemKey);
        for (const need of needs) {
            await pingNearbyVolunteers(bundle, {
                type: NOTIFICATION_TYPES.NEW_PICKUP,
                title: "New pickup near you",
                message: `${bundle.available} ${bundle.category} ${bundle.itemType}s ready to collect`,
                bundleId: bundle.bundleId,
            }, need);
        }
        await notifyBoardChanged({ bundleId: bundle.bundleId });
    } catch (error) {
        console.error("notifyNewStock failed:", error);
    }
};

const notifyNewNeed = async (need) => {
    try {
        const bundles = await Bundle.findAvailable(need.itemKey);
        for (const bundle of bundles) {
            await pingNearbyVolunteers(bundle, {
                type: NOTIFICATION_TYPES.NEW_PICKUP,
                title: need.urgency === "URGENT" ? "Urgent: a shelter needs help" : "A shelter needs help",
                message: `${need.qtyOpen} ${need.category} ${need.itemType}s needed, stock is near you`,
                needId: need.needId,
                bundleId: bundle.bundleId,
                email: need.urgency === "URGENT",
            }, need);
        }
        await notifyBoardChanged({ needId: need.needId });
    } catch (error) {
        console.error("notifyNewNeed failed:", error);
    }
};

const notifyClaimMade = async (claim) => {
    await sendNotification(claim.shelterId, {
        type: NOTIFICATION_TYPES.CLAIM_MADE,
        title: "Help is on the way",
        message: `${claim.qty} items claimed for you`,
        claimId: claim.claimId,
        email: true,
    });
    await sendNotification(claim.providerId, {
        type: NOTIFICATION_TYPES.CLAIM_MADE,
        title: "Pickup coming",
        message: `A volunteer will collect ${claim.qty} items`,
        claimId: claim.claimId,
    });
    await notifyBoardChanged({ claimId: claim.claimId });
};

const notifyClaimUpdated = async (claim) => {
    try {
        await pushToUsers([claim.volunteerId, claim.shelterId, claim.providerId], {
            type: "claim.updated",
            claimId: claim.claimId,
            status: claim.status,
        });
    } catch (error) {
        console.error("notifyClaimUpdated failed:", error);
    }
};

const notifyClaimReleased = async (claim) => {
    await sendNotification(claim.volunteerId, {
        type: NOTIFICATION_TYPES.CLAIM_RELEASED,
        title: claim.status === "EXPIRED" ? "Your claim expired" : "Claim updated",
        message:
            claim.status === "EXPIRED"
                ? `The ${claim.qty} items went back on the board`
                : `Your claim is now ${claim.status === "CLAIMED" ? `${claim.qty} items` : claim.status.toLowerCase()}`,
        claimId: claim.claimId,
    });
    await notifyClaimUpdated(claim);
    await notifyBoardChanged({ claimId: claim.claimId });
};

const notifyPickedUp = async (claim) => {
    await sendNotification(claim.shelterId, {
        type: NOTIFICATION_TYPES.PICKED_UP,
        title: "On the way",
        message: `${claim.qty} items picked up and heading to you`,
        claimId: claim.claimId,
    });
    await notifyClaimUpdated(claim);
};

const notifyDelivered = async (claim) => {
    await sendNotification(claim.providerId, {
        type: NOTIFICATION_TYPES.DELIVERED,
        title: "Your donation arrived",
        message: `${claim.qty} items reached the shelter`,
        claimId: claim.claimId,
        email: true,
    });
    await sendNotification(claim.shelterId, {
        type: NOTIFICATION_TYPES.DELIVERED,
        title: "Delivered",
        message: `${claim.qty} items delivered`,
        claimId: claim.claimId,
    });
    await notifyClaimUpdated(claim);
    await notifyBoardChanged({ claimId: claim.claimId });
};

const notifyNeedChanged = async (claim) => {
    const { dropHere, surplus } = claim.pendingChange;
    await sendNotification(claim.volunteerId, {
        type: NOTIFICATION_TYPES.NEED_CHANGED,
        title: "The shelter needs fewer now",
        message: `Drop ${dropHere} there. Reroute or return the other ${surplus}`,
        claimId: claim.claimId,
        email: true,
    });
    await notifyClaimUpdated(claim);
};

const notifyRerouted = async (claim) => {
    await sendNotification(claim.shelterId, {
        type: NOTIFICATION_TYPES.REROUTED,
        title: "Extra items heading your way",
        message: `${claim.qty} items rerouted to you`,
        claimId: claim.claimId,
        email: true,
    });
    await notifyClaimUpdated(claim);
    await notifyBoardChanged({ claimId: claim.claimId });
};

const notifyReturnComing = async (claim) => {
    await sendNotification(claim.providerId, {
        type: NOTIFICATION_TYPES.RETURN_COMING,
        title: "Items coming back",
        message: `A volunteer is bringing ${claim.qty} items back to you`,
        claimId: claim.claimId,
        email: true,
    });
    await notifyClaimUpdated(claim);
};

// An overdue trip was reported as never arriving. Tell the volunteer and the other side.
const notifyNotDelivered = async (claim, reporterRole, toShelter = true) => {
    await sendNotification(claim.volunteerId, {
        type: NOTIFICATION_TYPES.NOT_DELIVERED,
        title: "Trip marked not delivered",
        message: `Your ${claim.qty} items were reported as not delivered`,
        claimId: claim.claimId,
        email: true,
    });
    // A lost return only concerns the collection point that reported it
    const other = reporterRole === "shelter" ? claim.providerId : toShelter ? claim.shelterId : null;
    if (other) await sendNotification(other, {
        type: NOTIFICATION_TYPES.NOT_DELIVERED,
        title: "Trip marked not delivered",
        message: `${claim.qty} items never arrived and were written off`,
        claimId: claim.claimId,
    });
    await notifyClaimUpdated(claim);
    await notifyBoardChanged({ claimId: claim.claimId });
};

export {
    sendNotification,
    notifyNotDelivered,
    pingNearbyVolunteers,
    notifyNewStock,
    notifyNewNeed,
    notifyClaimMade,
    notifyClaimUpdated,
    notifyBoardChanged,
    notifyClaimReleased,
    notifyPickedUp,
    notifyDelivered,
    notifyNeedChanged,
    notifyRerouted,
    notifyReturnComing,
};