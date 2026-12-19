import { Schema, model } from "../utils/dynamoModel.js";
import { ROLES } from "../constants.js";

const userSchema = new Schema(
    {
        userId: {
            type: String,
            hashKey: true,
        },

        role: {
            type: String,
            required: true,
            enum: Object.values(ROLES),
            index: { name: "byRole", rangeKey: "userId" },
        },

        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },

        phone: {
            type: String,
            trim: true,
        },

        lat: { type: Number },
        lng: { type: Number },

        homeLat: { type: Number },
        homeLng: { type: Number },

        lastLat: { type: Number },
        lastLng: { type: Number },
        lastSeenAt: { type: String },

        // Volunteer preference: maximum straight-line Haversine distance from their location to a pickup. Empty = any.
        travelKm: { type: Number },

        activeClaims: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    {
        timestamps: true,
    }
);

userSchema.methods.hasPin = function () {
    return Number.isFinite(this.lat) && Number.isFinite(this.lng);
};

userSchema.methods.lastPosition = function () {
    if (Number.isFinite(this.lastLat) && Number.isFinite(this.lastLng)) {
        return { lat: this.lastLat, lng: this.lastLng };
    }
    if (Number.isFinite(this.homeLat) && Number.isFinite(this.homeLng)) {
        return { lat: this.homeLat, lng: this.homeLng };
    }
    return null;
};

userSchema.statics.saveLocation = async function (userId, lat, lng) {
    return this.findByIdAndUpdate(userId, {
        lastLat: lat,
        lastLng: lng,
        lastSeenAt: new Date().toISOString(),
    });
};

export const User = model("Users", userSchema);
