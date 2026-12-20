import { Schema, model } from "../utils/dynamoModel.js";
import { CLAIM_STATUS, ACTIVE_CLAIM_STATUSES, LIMITS } from "../constants.js";
import { newId } from "../utils/ids.js";

// One trip: one bundle -> one need, carried by one volunteer.
// A reroute or a return creates a child claim with parentClaimId.
const claimSchema = new Schema(
    {
        claimId: {
            type: String,
            hashKey: true,
            default: () => newId("clm"),
        },

        bundleId: {
            type: String,
            required: true,
            index: { name: "byBundle", rangeKey: "createdAt" },
        },

        needId: {
            type: String,
            required: true,
            index: { name: "byNeed", rangeKey: "createdAt" },
        },

        volunteerId: {
            type: String,
            required: true,
            index: { name: "byVolunteer", rangeKey: "createdAt" },
        },

        providerId: {
            type: String,
            required: true,
        },

        shelterId: {
            type: String,
            required: true,
        },

        qty: {
            type: Number,
            required: true,
            min: 0,
        },

        status: {
            type: String,
            enum: Object.values(CLAIM_STATUS),
            default: CLAIM_STATUS.CLAIMED,
            index: { name: "byStatus", rangeKey: "claimExpiresAt" },
        },

        claimExpiresAt: { type: Number },
        scheduleName: { type: String },
        pickedUpAt: { type: String },
        deliveredAt: { type: String },
        parentClaimId: { type: String },

        // The collection point reads this code to the volunteer at pickup. Never sent to volunteers or shelters.
        pickupCode: { type: String },
        pickupAttempts: { type: Number, default: 0 },

        // Set at pickup: after this the trip is overdue and can be reported as not delivered
        deliverBy: { type: Number },
        reportedBy: { type: String },

        pendingChange: {
            type: Object,
        },
    },
    {
        timestamps: true,
    }
);

claimSchema.methods.isActive = function () {
    return ACTIVE_CLAIM_STATUSES.includes(this.status);
};

// When the trip becomes overdue. Older trips have no deliverBy, so it is worked out from the pickup time.
claimSchema.methods.dueAt = function () {
    if (this.deliverBy) return this.deliverBy;
    return this.pickedUpAt ? Date.parse(this.pickedUpAt) + LIMITS.DELIVERY_WINDOW_MS : null;
};

claimSchema.methods.isOverdue = function (now = Date.now()) {
    const due = this.dueAt();
    return [CLAIM_STATUS.PICKED_UP, CLAIM_STATUS.RETURNING].includes(this.status) && !!due && due <= now;
};

// What a user may see. Only the collection point gets the pickup code.
claimSchema.methods.view = function (role) {
    const { pickupCode, pickupAttempts = 0, ...rest } = this.toObject();
    const shown = { ...rest, deliverBy: this.dueAt() ?? undefined, overdue: this.isOverdue() };
    // Pickup and return both use the collection point's code
    if (role === "provider" && [CLAIM_STATUS.CLAIMED, CLAIM_STATUS.RETURNING].includes(this.status) && pickupCode) {
        shown.pickupLocked = pickupAttempts >= LIMITS.PICKUP_ATTEMPTS;
        if (!shown.pickupLocked) shown.pickupCode = pickupCode;
    }
    return shown;
};

claimSchema.statics.findStale = async function (now = Date.now(), limit) {
    return this.find({ status: CLAIM_STATUS.CLAIMED, claimExpiresAt: { $lt: now } }, { limit });
};

export const Claim = model("Claims", claimSchema);
