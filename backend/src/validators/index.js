import { z } from "zod";
import { ITEM_TYPES, CATEGORIES, URGENCY, ROLES } from "../constants.js";

const qty = z.number().int().positive().max(10_000);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const itemType = z.enum(ITEM_TYPES);
const category = z.enum(CATEGORIES);
const urgency = z.enum(Object.values(URGENCY));

const notificationIds = z.array(z.string().trim().min(1)).min(1);

const id = z.string().trim().min(1);
const coordinate = (range) => z.string().trim().min(1).pipe(z.coerce.number().pipe(range));

const schemas = {
    updateMe: z
        .object({
            name: z.string().trim().min(1).max(80),
            phone: z.string().max(20),
            lat,
            lng,
            homeLat: lat,
            homeLng: lng,
            travelKm: z.number().positive().max(500).nullable(),
        })
        .partial()
        .strict()
        .refine((body) => Object.keys(body).length > 0, "Nothing to update"),

    location: z.object({ lat, lng }).strict(),

    boardQuery: z
        .object({
            lat: coordinate(lat).optional(),
            lng: coordinate(lng).optional(),
            maxKm: coordinate(z.number().positive().max(500)).optional(),
        })
        .refine(({ lat, lng }) => (lat === undefined) === (lng === undefined), "Send both lat and lng"),

    createBundle: z.object({ itemType, category, qty }).strict(),

    adjustBundle: z.object({ qty, reason: z.string().trim().min(3).max(200) }).strict(),

    createNeed: z.object({ itemType, category, qty, urgency }).strict(),

    updateNeed: z
        .object({ qty: z.number().int().min(0).max(10_000), urgency })
        .partial()
        .strict()
        .refine((body) => Object.keys(body).length > 0, "Nothing to update"),

    createClaim: z.object({ bundleId: id, needId: id, qty }).strict(),

    // code: the collection point's 4-digit pickup code (trips claimed before codes existed may leave it out)
    pickup: z.object({ counted: z.number().int().min(0), code: z.string().regex(/^\d{4}$/, "Code is 4 digits").optional() }).strict(),

    deliver: z.object({ code: z.string().regex(/^\d{4}$/, "Code is 4 digits") }).strict(),

    resolve: z.discriminatedUnion("choice", [
        z.object({ choice: z.literal("reroute"), targetNeedId: id }).strict(),
        z.object({ choice: z.literal("return") }).strict(),
    ]),

    notificationQuery: z.object({
        unread: z.enum(["1", "0", "true", "false"]).optional().transform(value => value === "1" || value === "true"),
    }),

    register: z
        .object({
            name: z.string().trim().min(2).max(80),
            email: z.string().trim().email(),
            role: z.enum(Object.values(ROLES)),
            phone: z.string().trim().max(20).optional(),
            lat: z.number().min(-90).max(90).optional(),
            lng: z.number().min(-180).max(180).optional(),
        })
        .strict(),

    login: z
        .object({
            email: z.string().trim().email().optional(),
            userId: z.string().trim().min(1).optional(),
        })
        .strict()
        .refine((body) => body.email || body.userId, { message: "Send email or userId" }),

    raceTest: z
        .object({
            stock: z.number().int().min(1).max(200).default(30),
            volunteers: z.number().int().min(2).max(40).default(20),
            qty: z.number().int().min(1).max(20).default(5),
        })
        .strict(),

    markRead: z.union([
        z.object({ ids: notificationIds }).strict(),
        z.object({ sks: notificationIds }).strict(),
        z.object({ all: z.literal(true) }).strict(),
    ]),
};

export { schemas };