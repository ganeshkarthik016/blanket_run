import { english } from "../i18n/translate.js";
import { strings } from "../i18n/strings.js";

const itemLabel = ({ itemType, category }, qty, t = english) => {
    const size = category === "kids" ? "kids" : "adult";
    const noun = itemType === "blanket" ? "Blanket" : itemType === "jacket" ? "Jacket" : "";
    const key = noun ? size + noun : "generic";
    const label = t("item." + key + (qty === 1 ? "" : "s"));
    return qty === undefined ? label : t("item.count", { qty, item: label });
};

const timeAgo = (iso, t = english) => {
    if (!iso) return "";
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (minutes < 1) return t("time.now");
    if (minutes < 60) return t("time.minutes", { n: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 24) return t("time.hours", { n: hours });
    return t("time.days", { n: Math.round(hours / 24) });
};

const counts = { STOCK_SHORT: "availableNow", NEED_FULL: "roomNow", WRONG_CODE: "attemptsLeft" };

const errorText = (error, t = english) => {
    const api = error?.api || {};
    const key = "error." + api.code;
    if (strings.en[key]) return t(key, {
        n: api.errors?.[0]?.[counts[api.code]] ?? 0,
        detail: api.message || t("error.generic"),
    });
    return api.message ? t("error.detail", { detail: api.message }) : t("error.generic");
};

// Existing notifications arrive as English text, including entries saved before this switch.
const titles = new Map(Object.entries(strings.en)
    .filter(([key]) => key.startsWith("bell.") || ["need.coming", "status.delivered"].includes(key))
    .map(([key, text]) => [text, key]));

const messages = [
    [/^(\d+) items claimed for you$/, "bell.reserved"],
    [/^A volunteer will collect (\d+) items$/, "bell.collect"],
    [/^The (\d+) items went back on the board$/, "bell.released"],
    [/^Your claim is now (\d+) items$/, "bell.change"],
    [/^(\d+) items picked up and heading to you$/, "bell.picked"],
    [/^(\d+) items reached the shelter$/, "bell.reached"],
    [/^(\d+) items delivered$/, "bell.delivered"],
    [/^Drop (\d+) there\. Reroute or return the other (\d+)$/, "bell.drop"],
    [/^(\d+) items rerouted to you$/, "bell.rerouted"],
    [/^A volunteer is bringing (\d+) items back to you$/, "bell.return"],
    [/^Your (\d+) items were reported as not delivered$/, "bell.lostYours"],
    [/^(\d+) items never arrived and were written off$/, "bell.lost"],
];

function notificationText(text, t = english) {
    if (!text) return text;
    if (titles.has(text)) return t(titles.get(text));
    const item = text.match(/^(\d+) (adult|kids) (blanket|jacket)s (ready to collect|needed, stock is near you)$/);
    if (item) {
        const [, qty, category, itemType, action] = item;
        return t(action === "ready to collect" ? "bell.ready" : "bell.near", {
            items: itemLabel({ category, itemType }, qty, t),
        });
    }
    for (const [pattern, key] of messages) {
        const match = text.match(pattern);
        if (match) return t(key, { qty: match[1], extra: match[2] });
    }
    return text;
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const hasValidCoordinate = (value) =>
    (typeof value === "number" || typeof value === "string")
    && !(typeof value === "string" && value.trim() === "")
    && Number.isFinite(Number(value));

export const hasValidCoordinates = (point) =>
    !!point && hasValidCoordinate(point.lat) && hasValidCoordinate(point.lng);

// start: where the volunteer is right now. Without it Google Maps picks the start itself,
// which on a laptop can be the first stop instead of you.
export const directionsUrl = (stops, start) => {
    const [destination, ...rest] = [...stops].reverse();
    const waypoints = rest.reverse().map((p) => `${p.lat},${p.lng}`).join("|");
    const origin = hasValidCoordinates(start) ? `&origin=${Number(start.lat).toFixed(5)},${Number(start.lng).toFixed(5)}` : "";

    return `https://www.google.com/maps/dir/?api=1${origin}&destination=${destination.lat},${destination.lng}`
        + (waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : "")
        + "&travelmode=driving";
};

export { itemLabel, timeAgo, errorText, notificationText, capitalize };
