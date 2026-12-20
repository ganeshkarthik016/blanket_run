import { ddb, TransactWriteCommand, UpdateCommand, cancellationCodes, isTxCancelled } from "../utils/ddb.js";
import { pushToUser } from "../utils/ws.js";
import { handoffCode } from "../utils/ids.js";
import { apiError } from "../utils/apiError.js";
import { scheduleClaimExpiry, cancelClaimExpiry } from "../utils/scheduler.js";
import { LIMITS, MOVE_REASONS, NEED_STATUS, CLAIM_STATUS } from "../constants.js";
import { User } from "../models/user.model.js";
import { Bundle } from "../models/bundle.model.js";
import { Need } from "../models/need.model.js";
import { Claim } from "../models/claim.model.js";
import { StockMovement } from "../models/stockMovement.model.js";
import { roadKm } from "../utils/geo.js";
import {
    notifyNewStock,
    notifyNewNeed,
    notifyClaimMade,
    notifyClaimReleased,
    notifyPickedUp,
    notifyDelivered,
    notifyNeedChanged,
    notifyRerouted,
    notifyReturnComing,
    notifyBoardChanged,
    notifyNotDelivered,
    notifyClaimUpdated,
} from "./notify.service.js";

// Every change to stock or need quantities lives here, each one a single TransactWriteItems
// that also writes a StockMovement row. Rules: design doc sections 7, 8 and 11.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Recompute qtyOpen and status from the numbers. Only writes if nobody changed the need meanwhile.
const syncNeed = async (needId) => {
    for (let attempt = 0; attempt < 3; attempt++) {
        const need = await Need.findById(needId);
        if (!need) return null;

        const oldStatus = need.status;
        need.qtyOpen = Math.max(0, need.qtyNeeded - need.qtyCommitted - need.qtyDelivered);
        const status = need.computeStatus();

        try {
            await ddb.send(
                new UpdateCommand({
                    TableName: Need.tableName,
                    Key: { needId },
                    UpdateExpression: "SET qtyOpen = :open, #s = :status, updatedAt = :now",
                    ConditionExpression: "qtyNeeded = :n AND qtyCommitted = :c AND qtyDelivered = :d AND #s = :old",
                    ExpressionAttributeNames: { "#s": "status" },
                    ExpressionAttributeValues: {
                        ":open": need.qtyOpen,
                        ":status": status,
                        ":now": new Date().toISOString(),
                        ":n": need.qtyNeeded,
                        ":c": need.qtyCommitted,
                        ":d": need.qtyDelivered,
                        ":old": oldStatus,
                    },
                })
            );
            need.status = status;
            return need;
        } catch (error) {
            if (error?.name !== "ConditionalCheckFailedException") throw error;
        }
    }
    return Need.findById(needId);
};

const getPin = async (userId) => {
    const user = await User.findById(userId);
    if (!user?.hasPin()) {
        throw new apiError(400, "Set your location pin first (PATCH /me)", "NO_PIN");
    }
    return user;
};

const addStock = async (providerId, { itemType, category, qty }) => {
    const provider = await getPin(providerId);

    const bundle = new Bundle({
        providerId,
        itemType,
        category,
        total: qty,
        lat: provider.lat,
        lng: provider.lng,
    });

    const movement = new StockMovement({
        bundleId: bundle.bundleId,
        to: "available",
        qty,
        actorId: providerId,
        reason: MOVE_REASONS.DONATION,
    });

    await ddb.send(
        new TransactWriteCommand({
            TransactItems: [await bundle.toTxPut(), await movement.toTxPut()],
        })
    );

    await notifyNewStock(bundle);
    return bundle;
};

const createNeed = async (shelterId, { itemType, category, qty, urgency }) => {
    const shelter = await getPin(shelterId);

    const need = await Need.create({
        shelterId,
        itemType,
        category,
        qtyNeeded: qty,
        urgency,
        lat: shelter.lat,
        lng: shelter.lng,
    });

    await notifyNewNeed(need);
    return need;
};

const claim = async (volunteerId, bundleId, needId, qty) => {
    const [bundle, need] = await Promise.all([Bundle.findById(bundleId), Need.findById(needId)]);
    if (!bundle) throw new apiError(404, "Bundle not found", "NOT_FOUND");
    if (!need) throw new apiError(404, "Need not found", "NOT_FOUND");
    if (bundle.itemKey !== need.itemKey) {
        throw new apiError(400, "Bundle and need are different items", "ITEM_MISMATCH");
    }

    const claimDoc = new Claim({
        bundleId,
        needId,
        volunteerId,
        providerId: bundle.providerId,
        shelterId: need.shelterId,
        qty,
        claimExpiresAt: Date.now() + LIMITS.CLAIM_WINDOW_MS,
        pickupCode: handoffCode(),
        pickupAttempts: 0,
    });

    const movement = new StockMovement({
        bundleId,
        from: "available",
        to: "reserved",
        qty,
        claimId: claimDoc.claimId,
        needId,
        actorId: volunteerId,
        reason: MOVE_REASONS.CLAIM,
    });

    const items = [
        // 0: bundle, available -> reserved
        {
            Update: {
                TableName: Bundle.tableName,
                Key: { bundleId },
                UpdateExpression: "SET #a = #a - :q, #r = #r + :q",
                ConditionExpression: "#a >= :q AND itemKey = :k",
                ExpressionAttributeNames: { "#a": "available", "#r": "reserved" },
                ExpressionAttributeValues: { ":q": qty, ":k": need.itemKey },
            },
        },
        // 1: need, take room
        {
            Update: {
                TableName: Need.tableName,
                Key: { needId },
                UpdateExpression: "SET qtyCommitted = qtyCommitted + :q, qtyOpen = qtyOpen - :q",
                ConditionExpression: "#s = :open AND qtyOpen >= :q",
                ExpressionAttributeNames: { "#s": "status" },
                ExpressionAttributeValues: { ":q": qty, ":open": NEED_STATUS.OPEN },
            },
        },
        // 2: volunteer, claim limit
        {
            Update: {
                TableName: User.tableName,
                Key: { userId: volunteerId },
                UpdateExpression: "ADD activeClaims :one",
                ConditionExpression:
                    "attribute_exists(userId) AND (attribute_not_exists(activeClaims) OR activeClaims < :max)",
                ExpressionAttributeValues: { ":one": 1, ":max": LIMITS.MAX_ACTIVE_CLAIMS },
            },
        },
        // 3: the claim, 4: the ledger row
        await claimDoc.toTxPut(),
        await movement.toTxPut(),
    ];

    for (let attempt = 0; ; attempt++) {
        try {
            await ddb.send(new TransactWriteCommand({ TransactItems: items }));
            break;
        } catch (error) {
            if (!isTxCancelled(error)) throw error;
            const codes = cancellationCodes(error);

            if (codes.includes("TransactionConflict")) {
                if (attempt === 0) {
                    await sleep(50 + Math.random() * 100);
                    continue;
                }
                throw new apiError(409, "Too many people claiming right now, try again", "BUSY");
            }
            if (codes[0] === "ConditionalCheckFailed") {
                const fresh = await Bundle.findById(bundleId);
                const availableNow = fresh?.available ?? 0;
                throw new apiError(409, `Only ${availableNow} left`, "STOCK_SHORT", [{ availableNow }]);
            }
            if (codes[1] === "ConditionalCheckFailed") {
                const fresh = await Need.findById(needId);
                const roomNow = fresh?.status === NEED_STATUS.OPEN ? fresh.qtyOpen : 0;
                throw new apiError(409, `Shelter only needs ${roomNow} more`, "NEED_FULL", [{ roomNow }]);
            }
            if (codes[2] === "ConditionalCheckFailed") {
                throw new apiError(409, "You have too many active claims", "CLAIM_LIMIT");
            }
            throw error;
        }
    }

    // After commit: need status, timer, then notifications. None of them may fail the claim.
    await syncNeed(needId);

    try {
        const scheduleName = await scheduleClaimExpiry(claimDoc.claimId, claimDoc.claimExpiresAt);
        claimDoc.scheduleName = scheduleName;
        await Claim.findByIdAndUpdate(claimDoc.claimId, { scheduleName });
    } catch (error) {
        console.error("Could not schedule claim expiry:", error);
    }

    await notifyClaimMade(claimDoc);
    return claimDoc;
};

// CLAIMED -> CANCELLED: reserved -> available, need gets the room back, volunteer frees a slot
const cancelClaim = async (volunteerId, claimId) => {
    const claimDoc = await Claim.findById(claimId);
    if (!claimDoc) throw new apiError(404, "Claim not found", "NOT_FOUND");
    if (claimDoc.volunteerId !== volunteerId) throw new apiError(403, "Not your claim", "FORBIDDEN");
    if (claimDoc.status !== CLAIM_STATUS.CLAIMED) {
        throw new apiError(409, `Claim is ${claimDoc.status}`, "CLAIM_NOT_ACTIVE");
    }

    const { bundleId, needId, qty } = claimDoc;
    const now = new Date().toISOString();

    const movement = new StockMovement({
        bundleId,
        from: "reserved",
        to: "available",
        qty,
        claimId,
        needId,
        actorId: volunteerId,
        reason: MOVE_REASONS.CANCEL,
    });

    const items = [
        // 0: the claim, only if still CLAIMED (a pickup or expiry may have won)
        {
            Update: {
                TableName: Claim.tableName,
                Key: { claimId },
                UpdateExpression: "SET #s = :cancelled, updatedAt = :now",
                ConditionExpression: "#s = :claimed AND volunteerId = :me",
                ExpressionAttributeNames: { "#s": "status" },
                ExpressionAttributeValues: {
                    ":cancelled": CLAIM_STATUS.CANCELLED,
                    ":claimed": CLAIM_STATUS.CLAIMED,
                    ":me": volunteerId,
                    ":now": now,
                },
            },
        },
        // 1: bundle, reserved -> available
        {
            Update: {
                TableName: Bundle.tableName,
                Key: { bundleId },
                UpdateExpression: "SET reserved = reserved - :q, available = available + :q, updatedAt = :now",
                ConditionExpression: "reserved >= :q",
                ExpressionAttributeValues: { ":q": qty, ":now": now },
            },
        },
        // 2: need, give the room back
        {
            Update: {
                TableName: Need.tableName,
                Key: { needId },
                UpdateExpression: "SET qtyCommitted = qtyCommitted - :q, updatedAt = :now",
                ConditionExpression: "qtyCommitted >= :q",
                ExpressionAttributeValues: { ":q": qty, ":now": now },
            },
        },
        // 3: volunteer, one less active claim
        {
            Update: {
                TableName: User.tableName,
                Key: { userId: volunteerId },
                UpdateExpression: "SET activeClaims = activeClaims - :one, updatedAt = :now",
                ConditionExpression: "activeClaims >= :one",
                ExpressionAttributeValues: { ":one": 1, ":now": now },
            },
        },
        // 4: the ledger row
        await movement.toTxPut(),
    ];

    for (let attempt = 0; ; attempt++) {
        try {
            await ddb.send(new TransactWriteCommand({ TransactItems: items }));
            break;
        } catch (error) {
            if (!isTxCancelled(error)) throw error;
            const codes = cancellationCodes(error);

            if (codes.includes("TransactionConflict")) {
                if (attempt === 0) {
                    await sleep(50 + Math.random() * 100);
                    continue;
                }
                throw new apiError(409, "Too many changes right now, try again", "BUSY");
            }
            if (codes[0] === "ConditionalCheckFailed") {
                const fresh = await Claim.findById(claimId);
                throw new apiError(409, `Claim is ${fresh?.status}`, "CLAIM_NOT_ACTIVE");
            }
            throw error;
        }
    }

    // After commit: stop the timer, fix the need's status, tell people. None of these may fail the cancel.
    await cancelClaimExpiry(claimDoc.scheduleName);
    await syncNeed(needId);

    const updated = await Claim.findById(claimId);
    await notifyClaimReleased(updated);
    return updated;
};


const nowIso = () => new Date().toISOString();

// One Update item for a transaction.
// change: numbers to add, e.g. { available: -5, reserved: 5 }. A field that goes down must not go below 0.
// set: plain values to set. remove: attributes to delete. conditions: extra checks using names/values.
const updateItem = (Model, key, { change = {}, set = {}, remove = [], conditions = [], names = {}, values = {} } = {}) => {
    const parts = [];
    const checks = [...conditions];
    const attributeNames = { ...names };
    const attributeValues = { ...values, ":now": nowIso() };

    Object.entries(change).forEach(([field, amount], i) => {
        if (!amount) return;
        attributeNames[`#c${i}`] = field;
        attributeValues[`:c${i}`] = amount;
        parts.push(`#c${i} = #c${i} + :c${i}`);
        if (amount < 0) {
            attributeValues[`:m${i}`] = -amount;
            checks.push(`#c${i} >= :m${i}`);
        }
    });

    Object.entries(set).forEach(([field, value], i) => {
        attributeNames[`#s${i}`] = field;
        attributeValues[`:s${i}`] = value;
        parts.push(`#s${i} = :s${i}`);
    });

    parts.push("updatedAt = :now");

    remove.forEach((field, i) => (attributeNames[`#r${i}`] = field));
    const removePart = remove.length ? " REMOVE " + remove.map((_, i) => `#r${i}`).join(", ") : "";

    return {
        Update: {
            TableName: Model.tableName,
            Key: key,
            UpdateExpression: "SET " + parts.join(", ") + removePart,
            ...(checks.length && { ConditionExpression: checks.join(" AND ") }),
            ExpressionAttributeNames: attributeNames,
            ExpressionAttributeValues: attributeValues,
        },
    };
};

// A claim moving from one status to another. Only works if it is still in `fromStatus`.
const claimItem = (claim, fromStatus, { set = {}, remove = [], conditions = [], names = {}, values = {} } = {}) =>
    updateItem(Claim, { claimId: claim.claimId }, {
        set,
        remove,
        conditions: ["#st = :from", ...conditions],
        names: { "#st": "status", ...names },
        values: { ":from": fromStatus, ...values },
    });

// Sends the transaction. Retries once on a conflict. On a failed condition, explain(index)
// says which item failed (index into items) and returns the apiError to throw.
const runTransaction = async (items, explain) => {
    for (let attempt = 0; ; attempt++) {
        try {
            await ddb.send(new TransactWriteCommand({ TransactItems: items }));
            return;
        } catch (error) {
            if (!isTxCancelled(error)) throw error;
            const codes = cancellationCodes(error);

            if (codes.includes("TransactionConflict")) {
                if (attempt === 0) {
                    await sleep(50 + Math.random() * 100);
                    continue;
                }
                throw new apiError(409, "Too many people are changing this right now, try again", "BUSY");
            }

            const failed = codes.indexOf("ConditionalCheckFailed");
            const known = failed === -1 ? null : await explain(failed);
            if (known) throw known;
            throw error;
        }
    }
};

const getOwnClaim = async (claimId, userId, field = "volunteerId") => {
    const claim = await Claim.findById(claimId);
    if (!claim) throw new apiError(404, "Claim not found", "NOT_FOUND");
    if (claim[field] !== userId) throw new apiError(403, "Not your claim", "FORBIDDEN");
    return claim;
};

const notActive = (claim) => new apiError(409, `Claim is ${claim.status}`, "CLAIM_NOT_ACTIVE");

// Called by the scheduler. Same as cancel, but only if the window really ran out and nobody picked up.
const expireClaim = async (claimId) => {
    const claimDoc = await Claim.findById(claimId);
    if (!claimDoc || claimDoc.status !== CLAIM_STATUS.CLAIMED) return { skipped: true };

    const { bundleId, needId, qty, volunteerId } = claimDoc;
    const now = new Date().toISOString();

    const movement = new StockMovement({
        bundleId,
        from: "reserved",
        to: "available",
        qty,
        claimId,
        needId,
        actorId: "system",
        reason: MOVE_REASONS.EXPIRE,
    });

    const items = [
        // 0: the claim, only if still CLAIMED and the time is up
        {
            Update: {
                TableName: Claim.tableName,
                Key: { claimId },
                UpdateExpression: "SET #s = :expired, updatedAt = :now",
                ConditionExpression: "#s = :claimed AND claimExpiresAt <= :t",
                ExpressionAttributeNames: { "#s": "status" },
                ExpressionAttributeValues: {
                    ":expired": CLAIM_STATUS.EXPIRED,
                    ":claimed": CLAIM_STATUS.CLAIMED,
                    ":t": Date.now(),
                    ":now": now,
                },
            },
        },
        // 1: bundle, reserved -> available
        {
            Update: {
                TableName: Bundle.tableName,
                Key: { bundleId },
                UpdateExpression: "SET reserved = reserved - :q, available = available + :q, updatedAt = :now",
                ConditionExpression: "reserved >= :q",
                ExpressionAttributeValues: { ":q": qty, ":now": now },
            },
        },
        // 2: need, give the room back
        {
            Update: {
                TableName: Need.tableName,
                Key: { needId },
                UpdateExpression: "SET qtyCommitted = qtyCommitted - :q, updatedAt = :now",
                ConditionExpression: "qtyCommitted >= :q",
                ExpressionAttributeValues: { ":q": qty, ":now": now },
            },
        },
        // 3: volunteer, one less active claim
        {
            Update: {
                TableName: User.tableName,
                Key: { userId: volunteerId },
                UpdateExpression: "SET activeClaims = activeClaims - :one, updatedAt = :now",
                ConditionExpression: "activeClaims >= :one",
                ExpressionAttributeValues: { ":one": 1, ":now": now },
            },
        },
        // 4: the ledger row
        await movement.toTxPut(),
    ];

    await runTransaction(items, async (failed) => {
        if (failed === 0) return new apiError(409, "Claim was picked up or cancelled first", "CLAIM_NOT_ACTIVE");
    });

    await syncNeed(needId);

    const updated = await Claim.findById(claimId);
    await notifyClaimReleased(updated);
    return updated;
};

// Refresh the collection point's page without putting the code in any event.
const refreshPickup = async (providerId, claimId) => {
    try {
        await pushToUser(providerId, { type: "claim.updated", claimId });
    } catch (error) {
        console.error("Pickup refresh failed", error.name);
    }
};

// Same rules as the shelter's handoff code: a wrong code counts one try in a conditional write,
// and the last try locks it until the collection point replaces it.
// status: CLAIMED at pickup, RETURNING when the volunteer brings extras back
const checkPickupCode = async (claimDoc, code, status = CLAIM_STATUS.CLAIMED) => {
    if (!claimDoc.pickupCode) return; // trips claimed before pickup codes existed
    if (!code) throw new apiError(400, "Enter the code from the collection point", "PICKUP_CODE_NEEDED");
    if ((claimDoc.pickupAttempts || 0) >= LIMITS.PICKUP_ATTEMPTS) {
        throw new apiError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
    }
    if (code === claimDoc.pickupCode) return;

    let attemptsLeft;
    try {
        const { Attributes } = await ddb.send(new UpdateCommand({
            TableName: Claim.tableName,
            Key: { claimId: claimDoc.claimId },
            UpdateExpression: "SET pickupAttempts = if_not_exists(pickupAttempts, :zero) + :one, updatedAt = :now",
            ConditionExpression: "#st = :claimed AND pickupCode = :code AND (attribute_not_exists(pickupAttempts) OR pickupAttempts < :max)",
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: {
                ":zero": 0, ":one": 1, ":now": nowIso(), ":claimed": status,
                ":code": claimDoc.pickupCode, ":max": LIMITS.PICKUP_ATTEMPTS,
            },
            ReturnValues: "UPDATED_NEW",
        }));
        attemptsLeft = LIMITS.PICKUP_ATTEMPTS - Attributes.pickupAttempts;
    } catch (error) {
        if (error.name !== "ConditionalCheckFailedException") throw error;
        const fresh = await Claim.findById(claimDoc.claimId);
        if (fresh?.status !== status) throw notActive(fresh);
        throw new apiError(409, "Check the current code with the collection point", "PICKUP_CODE_CHANGED");
    }
    if (!attemptsLeft) {
        await refreshPickup(claimDoc.providerId, claimDoc.claimId);
        throw new apiError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
    }
    throw new apiError(409, `Wrong code, ${attemptsLeft} tries left`, "WRONG_CODE", [{ attemptsLeft }]);
};

// CLAIMED -> PICKED_UP: reserved -> inTransit. If the shelf had fewer, the rest goes to adjusted.
// The volunteer must enter the collection point's pickup code.
const pickup = async (volunteerId, claimId, counted, code) => {
    const claimDoc = await getOwnClaim(claimId, volunteerId);
    if (claimDoc.status !== CLAIM_STATUS.CLAIMED) throw notActive(claimDoc);
    if (claimDoc.claimExpiresAt <= Date.now()) throw new apiError(409, "Pickup window expired", "CLAIM_NOT_ACTIVE");
    if (counted < 1) throw new apiError(400, "Nothing picked up? Cancel the claim instead", "BAD_REQUEST");
    if (counted > claimDoc.qty) throw new apiError(400, `You claimed ${claimDoc.qty}, not ${counted}`, "BAD_REQUEST");
    await checkPickupCode(claimDoc, code);

    const short = claimDoc.qty - counted;
    const codeChecks = claimDoc.pickupCode
        ? { conditions: ["pickupCode = :pc", "pickupAttempts < :pmax"], values: { ":pc": code, ":pmax": LIMITS.PICKUP_ATTEMPTS } }
        : { conditions: [], values: {} };

    const items = [
        // 0: the claim. The code is checked again in the write, so a code replaced meanwhile cannot slip through.
        claimItem(claimDoc, CLAIM_STATUS.CLAIMED, {
            set: { status: CLAIM_STATUS.PICKED_UP, qty: counted, pickedUpAt: nowIso(), deliverBy: Date.now() + LIMITS.DELIVERY_WINDOW_MS },
            conditions: ["qty = :q", "claimExpiresAt > :at", ...codeChecks.conditions],
            values: { ":q": claimDoc.qty, ":at": Date.now(), ...codeChecks.values },
        }),
        // 1: bundle
        updateItem(Bundle, { bundleId: claimDoc.bundleId }, {
            change: { reserved: -claimDoc.qty, inTransit: counted, adjusted: short },
        }),
        // 2: ledger, picked up
        await new StockMovement({
            bundleId: claimDoc.bundleId,
            from: "reserved",
            to: "inTransit",
            qty: counted,
            claimId,
            needId: claimDoc.needId,
            actorId: volunteerId,
            reason: MOVE_REASONS.PICKUP,
        }).toTxPut(),
    ];

    if (short > 0) {
        items.push(
            // 3: need gets the missing items back as room
            updateItem(Need, { needId: claimDoc.needId }, { change: { qtyCommitted: -short } }),
            // 4: ledger, count fix
            await new StockMovement({
                bundleId: claimDoc.bundleId,
                from: "reserved",
                to: "adjusted",
                qty: short,
                claimId,
                needId: claimDoc.needId,
                actorId: volunteerId,
                reason: MOVE_REASONS.COUNT_AT_PICKUP,
            }).toTxPut()
        );
    }

    await runTransaction(items, async (failed) => {
        if (failed !== 0) return null;
        const fresh = await Claim.findById(claimId);
        if (fresh?.status === CLAIM_STATUS.CLAIMED && fresh.pickupCode !== claimDoc.pickupCode) {
            return new apiError(409, "Check the current code with the collection point", "PICKUP_CODE_CHANGED");
        }
        if (fresh?.status === CLAIM_STATUS.CLAIMED && (fresh.pickupAttempts || 0) >= LIMITS.PICKUP_ATTEMPTS) {
            return new apiError(409, "Ask the collection point for a new code", "PICKUP_CODE_LOCKED");
        }
        return notActive(fresh);
    });

    await cancelClaimExpiry(claimDoc.scheduleName);
    if (short > 0) await syncNeed(claimDoc.needId);

    const updated = await Claim.findById(claimId);
    await notifyPickedUp(updated);
    return updated;
};

// Only the collection point of this trip can replace a locked pickup code.
// The old code and the lock are checked in the write so two resets cannot both succeed.
const resetPickupCode = async (providerId, claimId) => {
    const claimDoc = await getOwnClaim(claimId, providerId, "providerId");
    const withCode = [CLAIM_STATUS.CLAIMED, CLAIM_STATUS.RETURNING];
    if (!withCode.includes(claimDoc.status) || !claimDoc.pickupCode) throw notActive(claimDoc);
    let replacement = handoffCode();
    while (replacement === claimDoc.pickupCode) replacement = handoffCode();
    try {
        await ddb.send(new UpdateCommand({
            TableName: Claim.tableName,
            Key: { claimId },
            UpdateExpression: "SET pickupCode = :next, pickupAttempts = :zero, updatedAt = :now",
            ConditionExpression: "providerId = :owner AND #st = :claimed AND pickupCode = :old AND pickupAttempts >= :max",
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: {
                ":owner": providerId, ":claimed": claimDoc.status, ":old": claimDoc.pickupCode,
                ":next": replacement, ":max": LIMITS.PICKUP_ATTEMPTS, ":zero": 0, ":now": nowIso(),
            },
        }));
    } catch (error) {
        if (error.name !== "ConditionalCheckFailedException") throw error;
        throw new apiError(409, "Refresh the trip before resetting its code", "PICKUP_CODE_CHANGED");
    }
    await refreshPickup(providerId, claimId);
    return { claimId, pickupCode: replacement };
};

// An overdue trip that never arrived. The shelter (for its delivery) or the collection point
// (for a delivery or a return) reports it. In one transaction: the items count as lost
// (inTransit -> adjusted), the shelter's need gets the room back so others can take it,
// and the volunteer's trip closes. Until someone reports it, a late delivery still works.
const reportNotDelivered = async (userId, role, claimId) => {
    const claimDoc = await Claim.findById(claimId);
    if (!claimDoc) throw new apiError(404, "Claim not found", "NOT_FOUND");
    const owner = role === "shelter" ? claimDoc.shelterId : role === "provider" ? claimDoc.providerId : null;
    if (owner !== userId) throw new apiError(403, "Not your trip", "FORBIDDEN");

    const { status } = claimDoc;
    const canReport = status === CLAIM_STATUS.PICKED_UP || (status === CLAIM_STATUS.RETURNING && role === "provider");
    if (!canReport) throw notActive(claimDoc);
    if (!claimDoc.isOverdue()) {
        throw new apiError(409, "This trip is not overdue yet", "NOT_OVERDUE", [{ deliverBy: claimDoc.dueAt() }]);
    }

    const toShelter = status === CLAIM_STATUS.PICKED_UP;
    const items = [
        // 0: the claim, only if nobody delivered or reported it meanwhile
        claimItem(claimDoc, status, {
            set: { status: CLAIM_STATUS.NOT_DELIVERED, reportedBy: userId },
            remove: ["pendingChange"],
        }),
        // 1: bundle, the items are lost
        updateItem(Bundle, { bundleId: claimDoc.bundleId }, { change: { inTransit: -claimDoc.qty, adjusted: claimDoc.qty } }),
        // 2: volunteer frees a slot and gets a missed trip on record
        {
            Update: {
                TableName: User.tableName,
                Key: { userId: claimDoc.volunteerId },
                UpdateExpression: "SET activeClaims = activeClaims - :one, updatedAt = :now ADD missedTrips :one",
                ConditionExpression: "activeClaims >= :one",
                ExpressionAttributeValues: { ":one": 1, ":now": nowIso() },
            },
        },
        // 3: ledger
        await new StockMovement({
            bundleId: claimDoc.bundleId,
            from: "inTransit",
            to: "adjusted",
            qty: claimDoc.qty,
            claimId,
            needId: claimDoc.needId,
            actorId: userId,
            reason: MOVE_REASONS.NOT_DELIVERED,
        }).toTxPut(),
    ];
    // 4: a delivery's need gets the room back. A return already let go of its need.
    if (toShelter) items.push(updateItem(Need, { needId: claimDoc.needId }, { change: { qtyCommitted: -claimDoc.qty } }));

    await runTransaction(items, async (failed) => {
        if (failed === 0) return notActive(await Claim.findById(claimId));
    });

    if (toShelter) await syncNeed(claimDoc.needId);

    const updated = await Claim.findById(claimId);
    await notifyNotDelivered(updated, role, toShelter);
    return updated;
};

// Refresh the owner's dashboard without including the code in any event.
const refreshHandoff = async (shelterId, needId) => {
    try {
        await pushToUser(shelterId, { type: "need.updated", needId });
    } catch (error) {
        console.error("Handoff refresh failed", error.name);
    }
};

// Only the owning shelter can replace a locked code. The old code and lock
// are checked in the write so concurrent resets cannot both succeed.
const resetHandoff = async (shelterId, needId) => {
    const need = await Need.findById(needId);
    if (!need || need.shelterId !== shelterId) throw new apiError(404, "Need not found", "NOT_FOUND");
    let replacement = handoffCode();
    while (replacement === need.handoffCode) replacement = handoffCode();
    try {
        await ddb.send(new UpdateCommand({
            TableName: Need.tableName,
            Key: { needId },
            UpdateExpression: "SET handoffCode = :next, codeAttempts = :zero, updatedAt = :now",
            ConditionExpression: "shelterId = :owner AND handoffCode = :old AND codeAttempts >= :max AND #st IN (:open, :covered)",
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: {
                ":owner": shelterId, ":old": need.handoffCode, ":next": replacement,
                ":max": LIMITS.HANDOFF_ATTEMPTS, ":zero": 0, ":now": nowIso(),
                ":open": NEED_STATUS.OPEN, ":covered": NEED_STATUS.COVERED,
            },
        }));
    } catch (error) {
        if (error.name !== "ConditionalCheckFailedException") throw error;
        throw new apiError(409, "Refresh the request before resetting its code", "CODE_CHANGED");
    }
    await refreshHandoff(shelterId, needId);
    return { handoffCode: replacement };
};

// PICKED_UP -> DELIVERED when the shelter's code matches: inTransit -> delivered
const deliver = async (volunteerId, claimId, code) => {
    const claimDoc = await getOwnClaim(claimId, volunteerId);
    if (claimDoc.status !== CLAIM_STATUS.PICKED_UP) throw notActive(claimDoc);
    if (claimDoc.pendingChange) {
        throw new apiError(409, "The shelter changed its need. Choose reroute or return first", "CHANGE_PENDING");
    }

    const need = await Need.findById(claimDoc.needId);
    if (need.codeAttempts >= LIMITS.HANDOFF_ATTEMPTS) {
        throw new apiError(409, "Ask the shelter for a new code", "CODE_LOCKED");
    }
    if (code !== need.handoffCode) {
        let attemptsLeft;
        try {
            const { Attributes } = await ddb.send(new UpdateCommand({
                TableName: Need.tableName,
                Key: { needId: need.needId },
                UpdateExpression: "ADD codeAttempts :one",
                ConditionExpression: "handoffCode = :code AND codeAttempts < :max",
                ExpressionAttributeValues: { ":one": 1, ":code": need.handoffCode, ":max": LIMITS.HANDOFF_ATTEMPTS },
                ReturnValues: "UPDATED_NEW",
            }));
            attemptsLeft = LIMITS.HANDOFF_ATTEMPTS - Attributes.codeAttempts;
        } catch (error) {
            if (error.name !== "ConditionalCheckFailedException") throw error;
            throw new apiError(409, "Check the current code with the shelter", "CODE_CHANGED");
        }
        if (!attemptsLeft) {
            await refreshHandoff(need.shelterId, need.needId);
            throw new apiError(409, "Ask the shelter for a new code", "CODE_LOCKED");
        }
        throw new apiError(409, `Wrong code, ${attemptsLeft} tries left`, "WRONG_CODE", [{ attemptsLeft }]);
    }

    const items = [
        // 0: the claim
        claimItem(claimDoc, CLAIM_STATUS.PICKED_UP, {
            set: { status: CLAIM_STATUS.DELIVERED, deliveredAt: nowIso() },
            conditions: ["attribute_not_exists(pendingChange)"],
        }),
        // 1: bundle
        updateItem(Bundle, { bundleId: claimDoc.bundleId }, { change: { inTransit: -claimDoc.qty, delivered: claimDoc.qty } }),
        // 2: need
        updateItem(Need, { needId: claimDoc.needId }, {
            change: { qtyCommitted: -claimDoc.qty, qtyDelivered: claimDoc.qty },
            conditions: ["handoffCode = :code", "codeAttempts < :max"],
            values: { ":code": code, ":max": LIMITS.HANDOFF_ATTEMPTS },
        }),
        // 3: volunteer
        updateItem(User, { userId: volunteerId }, { change: { activeClaims: -1 } }),
        // 4: ledger
        await new StockMovement({
            bundleId: claimDoc.bundleId,
            from: "inTransit",
            to: "delivered",
            qty: claimDoc.qty,
            claimId,
            needId: claimDoc.needId,
            actorId: volunteerId,
            reason: MOVE_REASONS.DELIVER,
        }).toTxPut(),
    ];

    await runTransaction(items, async (failed) => {
        if (failed === 2) return new apiError(409, "Check the current code with the shelter", "CODE_CHANGED");
        if (failed === 0) {
            const fresh = await Claim.findById(claimId);
            if (fresh.pendingChange) {
                return new apiError(409, "The shelter changed its need. Choose reroute or return first", "CHANGE_PENDING");
            }
            return notActive(fresh);
        }
    });

    await syncNeed(claimDoc.needId);

    const updated = await Claim.findById(claimId);
    await notifyDelivered(updated);
    return updated;
};

// Nearest other open need for the same item with room for `qty`
const findRerouteTarget = async (need, qty) => {
    const options = await Need.findOpenByItem(need.itemKey);
    return options
        .filter((option) => option.needId !== need.needId && option.qtyOpen >= qty)
        .sort((a, b) => roadKm(need, a) - roadKm(need, b))[0];
};

// Raise: more room. Lower or cancel: shrink claims not picked up yet (newest first),
// then ask volunteers already on the road to reroute or return the rest.
const changeNeed = async (shelterId, needId, { qty, urgency, cancel = false }) => {
    const need = await Need.findById(needId);
    if (!need || need.shelterId !== shelterId) throw new apiError(404, "Need not found", "NOT_FOUND");
    if ([NEED_STATUS.CANCELLED, NEED_STATUS.FULFILLED].includes(need.status)) {
        throw new apiError(409, `Need is ${need.status}`, "NEED_CLOSED");
    }

    const newQty = cancel ? need.qtyDelivered : (qty ?? need.qtyNeeded);
    if (newQty < need.qtyDelivered) {
        throw new apiError(400, `${need.qtyDelivered} already delivered, cannot go lower`, "BAD_REQUEST");
    }

    const cut = Math.max(0, need.qtyCommitted + need.qtyDelivered - newQty);
    const set = {
        qtyNeeded: newQty,
        ...(urgency && { urgency }),
        ...(cancel && { status: NEED_STATUS.CANCELLED }),
        ...(cut > 0 && { qtyOpen: 0 }),
    };

    // Step 1: the new numbers, only if nobody changed the need meanwhile. While cutting, qtyOpen stays 0.
    try {
        await ddb.send(
            new TransactWriteCommand({
                TransactItems: [
                    updateItem(Need, { needId }, {
                        set,
                        change: { version: 1 },
                        conditions: ["version = :v"],
                        values: { ":v": need.version },
                    }),
                ],
            })
        );
    } catch (error) {
        if (isTxCancelled(error)) throw new apiError(409, "This need just changed, reload and try again", "BUSY");
        throw error;
    }

    let left = cut;

    // Step 2: claims not picked up yet, newest first: give the stock back to the shelf
    const claims = await Claim.find({ needId }, { sort: "desc" });

    for (const claimDoc of claims.filter((c) => c.status === CLAIM_STATUS.CLAIMED)) {
        if (left <= 0) break;
        const take = Math.min(claimDoc.qty, left);
        const whole = take === claimDoc.qty;

        const items = [
            claimItem(claimDoc, CLAIM_STATUS.CLAIMED, {
                set: whole ? { status: CLAIM_STATUS.CANCELLED } : { qty: claimDoc.qty - take },
                conditions: ["qty = :q"],
                values: { ":q": claimDoc.qty },
            }),
            updateItem(Bundle, { bundleId: claimDoc.bundleId }, { change: { reserved: -take, available: take } }),
            updateItem(Need, { needId }, { change: { qtyCommitted: -take } }),
            await new StockMovement({
                bundleId: claimDoc.bundleId,
                from: "reserved",
                to: "available",
                qty: take,
                claimId: claimDoc.claimId,
                needId,
                actorId: shelterId,
                reason: MOVE_REASONS.NEED_LOWERED,
            }).toTxPut(),
        ];
        if (whole) items.push(updateItem(User, { userId: claimDoc.volunteerId }, { change: { activeClaims: -1 } }));

        try {
            await runTransaction(items, async () => null);
        } catch (error) {
            console.error("Could not shrink claim, it probably changed:", claimDoc.claimId, error?.name);
            continue;
        }

        if (whole) await cancelClaimExpiry(claimDoc.scheduleName);
        left -= take;
        await notifyClaimReleased({ ...claimDoc, qty: whole ? claimDoc.qty : claimDoc.qty - take, status: whole ? CLAIM_STATUS.CANCELLED : claimDoc.status });
    }

    // Step 3: claims already on the road: ask the volunteer what to do with the extra
    for (const claimDoc of claims.filter((c) => c.status === CLAIM_STATUS.PICKED_UP)) {
        if (left <= 0) break;
        const alreadyAsked = claimDoc.pendingChange?.surplus || 0;
        const surplus = Math.min(claimDoc.qty, alreadyAsked + left);
        if (surplus === alreadyAsked) continue;

        const target = await findRerouteTarget(need, surplus);
        const pendingChange = { dropHere: claimDoc.qty - surplus, surplus, suggestedNeedId: target?.needId || null };

        try {
            await runTransaction([claimItem(claimDoc, CLAIM_STATUS.PICKED_UP, { set: { pendingChange } })], async () => null);
        } catch (error) {
            console.error("Could not ask for reroute, claim changed:", claimDoc.claimId, error?.name);
            continue;
        }

        left -= surplus - alreadyAsked;
        await notifyNeedChanged({ ...claimDoc, pendingChange });
    }

    const updated = await syncNeed(needId);
    if (cut === 0 && newQty > need.qtyNeeded) await notifyNewNeed(updated);
    else await notifyBoardChanged({ needId });
    return updated;
};

// The volunteer answers the shelter's change: reroute the extra to another shelter, or bring it back
const resolveChange = async (volunteerId, claimId, choice, targetNeedId) => {
    const claimDoc = await getOwnClaim(claimId, volunteerId);
    if (claimDoc.status !== CLAIM_STATUS.PICKED_UP || !claimDoc.pendingChange) throw notActive(claimDoc);

    const { surplus } = claimDoc.pendingChange;
    const dropHere = claimDoc.qty - surplus;
    const wholeLoad = dropHere === 0;

    let target = null;
    if (choice === "reroute") {
        target = await Need.findById(targetNeedId);
        if (!target || target.itemKey !== (await Bundle.findById(claimDoc.bundleId)).itemKey) {
            throw new apiError(400, "That shelter needs a different item", "ITEM_MISMATCH");
        }
    }

    const items = [];

    // 0: the claim on the road. Whole load: it changes destination. Part: it keeps dropHere.
    if (wholeLoad) {
        items.push(
            claimItem(claimDoc, CLAIM_STATUS.PICKED_UP, {
                set: target
                    ? { needId: target.needId, shelterId: target.shelterId, deliverBy: Date.now() + LIMITS.DELIVERY_WINDOW_MS }
                    : { status: CLAIM_STATUS.RETURNING, pickupCode: handoffCode(), pickupAttempts: 0, deliverBy: Date.now() + LIMITS.DELIVERY_WINDOW_MS },
                remove: ["pendingChange"],
                conditions: ["qty = :q"],
                values: { ":q": claimDoc.qty },
            })
        );
    } else {
        items.push(
            claimItem(claimDoc, CLAIM_STATUS.PICKED_UP, {
                set: { qty: dropHere },
                remove: ["pendingChange"],
                conditions: ["qty = :q"],
                values: { ":q": claimDoc.qty },
            })
        );
    }

    // 1: the old need lets go of the extra
    items.push(updateItem(Need, { needId: claimDoc.needId }, { change: { qtyCommitted: -surplus } }));

    // 2: the new need takes it (reroute only)
    if (target) {
        items.push(
            updateItem(Need, { needId: target.needId }, {
                change: { qtyCommitted: surplus, qtyOpen: -surplus },
                conditions: ["#ns = :open"],
                names: { "#ns": "status" },
                values: { ":open": NEED_STATUS.OPEN },
            })
        );
    }

    // A separate trip for the extra, unless the whole load moved
    let child = null;
    if (!wholeLoad) {
        child = new Claim({
            bundleId: claimDoc.bundleId,
            needId: target ? target.needId : claimDoc.needId,
            volunteerId,
            providerId: claimDoc.providerId,
            shelterId: target ? target.shelterId : claimDoc.shelterId,
            qty: surplus,
            status: target ? CLAIM_STATUS.PICKED_UP : CLAIM_STATUS.RETURNING,
            pickedUpAt: claimDoc.pickedUpAt,
            deliverBy: Date.now() + LIMITS.DELIVERY_WINDOW_MS,
            parentClaimId: claimId,
            // A return is finished with the collection point's code, the same way as a pickup
            ...(!target && { pickupCode: handoffCode(), pickupAttempts: 0 }),
        });
        items.push(await child.toTxPut());
        items.push(updateItem(User, { userId: volunteerId }, { change: { activeClaims: 1 } }));
    }

    if (target) {
        items.push(
            await new StockMovement({
                bundleId: claimDoc.bundleId,
                from: "inTransit",
                to: "inTransit",
                qty: surplus,
                claimId: child?.claimId || claimId,
                needId: claimDoc.needId,
                toNeedId: target.needId,
                actorId: volunteerId,
                reason: MOVE_REASONS.REROUTE,
            }).toTxPut()
        );
    }

    await runTransaction(items, async (failed) => {
        if (failed === 0) return notActive(await Claim.findById(claimId));
        if (target && failed === 2) {
            const fresh = await Need.findById(target.needId);
            const roomNow = fresh?.status === NEED_STATUS.OPEN ? fresh.qtyOpen : 0;
            return new apiError(409, `That shelter only needs ${roomNow} more`, "NEED_FULL", [{ roomNow }]);
        }
    });

    await syncNeed(claimDoc.needId);
    if (target) await syncNeed(target.needId);

    const updated = await Claim.findById(claimId);
    const moved = child || updated;
    if (target) await notifyRerouted(moved);
    else await notifyReturnComing(moved);

    return { claim: updated, child };
};

// Where the extra can go: the nearest open requests for the same item with room for all of it
const rerouteOptions = async (volunteerId, claimId, from) => {
    const claimDoc = await getOwnClaim(claimId, volunteerId);
    if (claimDoc.status !== CLAIM_STATUS.PICKED_UP || !claimDoc.pendingChange) throw notActive(claimDoc);
    const need = await Need.findById(claimDoc.needId);
    const start = from || need;
    const options = await Need.findOpenByItem(need.itemKey);
    return options
        .filter((option) => option.needId !== need.needId && option.qtyOpen >= claimDoc.pendingChange.surplus)
        .map((option) => ({
            needId: option.needId,
            shelterId: option.shelterId,
            qtyOpen: option.qtyOpen,
            urgency: option.urgency,
            lat: option.lat,
            lng: option.lng,
            km: Math.round(roadKm(start, option) * 10) / 10,
        }))
        .sort((a, b) => a.km - b.km)
        .slice(0, 3);
};

// RETURNING -> RETURNED: the extra is back on the shelf and on the board again
const finishReturn = async (claimDoc, actorId, codeChecks = { conditions: [], values: {} }) => {
    const { claimId } = claimDoc;
    const items = [
        claimItem(claimDoc, CLAIM_STATUS.RETURNING, { set: { status: CLAIM_STATUS.RETURNED }, ...codeChecks }),
        updateItem(Bundle, { bundleId: claimDoc.bundleId }, { change: { inTransit: -claimDoc.qty, available: claimDoc.qty } }),
        updateItem(User, { userId: claimDoc.volunteerId }, { change: { activeClaims: -1 } }),
        await new StockMovement({
            bundleId: claimDoc.bundleId,
            from: "inTransit",
            to: "available",
            qty: claimDoc.qty,
            claimId,
            actorId,
            reason: MOVE_REASONS.RETURN,
        }).toTxPut(),
    ];

    await runTransaction(items, async (failed) => {
        if (failed !== 0) return null;
        const fresh = await Claim.findById(claimId);
        if (fresh?.status === CLAIM_STATUS.RETURNING && fresh.pickupCode !== claimDoc.pickupCode) {
            return new apiError(409, "Check the current code with the collection point", "PICKUP_CODE_CHANGED");
        }
        return notActive(fresh);
    });

    const updated = await Claim.findById(claimId);
    await notifyClaimUpdated(updated);
    await notifyNewStock(await Bundle.findById(claimDoc.bundleId));
    return updated;
};

// The volunteer is back at the collection point and enters its return code
const returnWithCode = async (volunteerId, claimId, code) => {
    const claimDoc = await getOwnClaim(claimId, volunteerId);
    if (claimDoc.status !== CLAIM_STATUS.RETURNING) throw notActive(claimDoc);
    if (!claimDoc.pickupCode) throw new apiError(409, "Ask the collection point to confirm the return", "RETURN_CONFIRM_NEEDED");
    await checkPickupCode(claimDoc, code, CLAIM_STATUS.RETURNING);
    return finishReturn(claimDoc, volunteerId, {
        conditions: ["pickupCode = :pc", "pickupAttempts < :pmax"],
        values: { ":pc": code, ":pmax": LIMITS.PICKUP_ATTEMPTS },
    });
};

// The collection point confirms a return itself (returns started before return codes existed)
const confirmReturn = async (providerId, claimId) => {
    const claimDoc = await getOwnClaim(claimId, providerId, "providerId");
    if (claimDoc.status !== CLAIM_STATUS.RETURNING) throw notActive(claimDoc);
    return finishReturn(claimDoc, providerId);
};

// Shelf has fewer than the app says: available -> adjusted, with a reason
const adjustStock = async (providerId, bundleId, qty, reason) => {
    const bundle = await Bundle.findById(bundleId);
    if (!bundle || bundle.providerId !== providerId) throw new apiError(404, "Bundle not found", "NOT_FOUND");

    const items = [
        updateItem(Bundle, { bundleId }, { change: { available: -qty, adjusted: qty } }),
        await new StockMovement({
            bundleId,
            from: "available",
            to: "adjusted",
            qty,
            actorId: providerId,
            reason: MOVE_REASONS.ADJUST,
            note: reason,
        }).toTxPut(),
    ];

    await runTransaction(items, async (failed) => {
        if (failed === 0) {
            const availableNow = (await Bundle.findById(bundleId))?.available ?? 0;
            return new apiError(409, `Only ${availableNow} free on the shelf`, "STOCK_SHORT", [{ availableNow }]);
        }
    });

    await notifyBoardChanged({ bundleId });
    return Bundle.findById(bundleId);
};

export {
    addStock,
    createNeed,
    claim,
    cancelClaim,
    expireClaim,
    pickup,
    deliver,
    resetHandoff,
    resetPickupCode,
    reportNotDelivered,
    rerouteOptions,
    returnWithCode,
    changeNeed,
    resolveChange,
    confirmReturn,
    adjustStock,
};
