export const STAGE = process.env.STAGE || "dev";
export const REGION = process.env.AWS_REGION || "ap-south-1";
export const IS_LOCAL = process.env.IS_LOCAL === "true" || process.env.AWS_SAM_LOCAL === "true";
export const DEMO_MODE = process.env.DEMO_MODE === "true";
export const DDB_ENDPOINT = process.env.DDB_ENDPOINT || undefined;
export const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
export const PORT = Number(process.env.PORT) || 4000;
export const TABLE_PREFIX = process.env.TABLE_PREFIX || `br-${STAGE}`;

export const COGNITO = {
    userPoolId: process.env.USER_POOL_ID,
    clientId: process.env.USER_POOL_CLIENT_ID,
};

export const WS_ENDPOINT = process.env.WS_ENDPOINT;
export const EXPIRE_FN_ARN = process.env.EXPIRE_FN_ARN;
export const SCHEDULER_ROLE_ARN = process.env.SCHEDULER_ROLE_ARN;

export const MAIL = {
    transport: process.env.MAIL_TRANSPORT || "ses",
    from: process.env.MAIL_FROM || "Blanket Run <no-reply@example.com>",
    gmailUser: process.env.GMAIL_USER,
    gmailPass: process.env.GMAIL_APP_PASSWORD,
};

export const ROLES = Object.freeze({
    PROVIDER: "provider",
    SHELTER: "shelter",
    VOLUNTEER: "volunteer",
});

export const ITEM_TYPES = Object.freeze(["blanket", "jacket"]);
export const CATEGORIES = Object.freeze(["adult", "kids"]);

export const URGENCY = Object.freeze({ LOW: "LOW", HIGH: "HIGH", URGENT: "URGENT" });
export const URGENCY_RANK = Object.freeze({ URGENT: 0, HIGH: 1, LOW: 2 });

export const NEED_STATUS = Object.freeze({
    OPEN: "OPEN",
    COVERED: "COVERED",
    FULFILLED: "FULFILLED",
    CANCELLED: "CANCELLED",
});

export const CLAIM_STATUS = Object.freeze({
    CLAIMED: "CLAIMED",
    PICKED_UP: "PICKED_UP",
    DELIVERED: "DELIVERED",
    CANCELLED: "CANCELLED",
    EXPIRED: "EXPIRED",
    RETURNING: "RETURNING",
    RETURNED: "RETURNED",
    NOT_DELIVERED: "NOT_DELIVERED",
});

export const ACTIVE_CLAIM_STATUSES = Object.freeze([CLAIM_STATUS.CLAIMED, CLAIM_STATUS.PICKED_UP]);

export const BUCKETS = Object.freeze(["available", "reserved", "inTransit", "delivered", "adjusted"]);

export const MOVE_REASONS = Object.freeze({
    DONATION: "donation",
    CLAIM: "claim",
    CANCEL: "cancel",
    EXPIRE: "expire",
    PICKUP: "pickup",
    COUNT_AT_PICKUP: "count at pickup",
    DELIVER: "deliver",
    NEED_LOWERED: "need lowered",
    REROUTE: "reroute",
    RETURN: "return",
    ADJUST: "adjust",
    NOT_DELIVERED: "not delivered",
});

export const NOTIFICATION_TYPES = Object.freeze({
    NEW_PICKUP: "NEW_PICKUP",
    CLAIM_MADE: "CLAIM_MADE",
    CLAIM_EXPIRING: "CLAIM_EXPIRING",
    CLAIM_RELEASED: "CLAIM_RELEASED",
    PICKED_UP: "PICKED_UP",
    NEED_CHANGED: "NEED_CHANGED",
    REROUTED: "REROUTED",
    RETURN_COMING: "RETURN_COMING",
    DELIVERED: "DELIVERED",
    NOT_DELIVERED: "NOT_DELIVERED",
});

export const LIMITS = Object.freeze({
    MAX_ACTIVE_CLAIMS: 2,
    CLAIM_WINDOW_MS: DEMO_MODE ? 2 * 60_000 : 30 * 60_000,
    HANDOFF_ATTEMPTS: 5,
    PICKUP_ATTEMPTS: 5,
    // After pickup, how long until the trip counts as overdue and can be reported
    DELIVERY_WINDOW_MS: DEMO_MODE ? 5 * 60_000 : 2 * 60 * 60_000,
    NEARBY_KM: 5,
    NEARBY_FALLBACK_KM: 10,
    NEARBY_MIN_VOLUNTEERS: 3,
    NOTIFICATION_TTL_DAYS: 7,
    CONNECTION_TTL_HOURS: 2,
    LOCATION_STALE_MS: 60_000,
});
