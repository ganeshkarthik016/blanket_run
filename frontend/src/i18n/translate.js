import { strings } from "./strings.js";

export function translator(lang, messages = lang === "hi" ? strings.hi : strings.en) {
    return (key, values = {}) => {
        const localized = Object.hasOwn(messages, key) && messages[key];
        const fallback = Object.hasOwn(strings.en, key) && strings.en[key];
        const text = localized || fallback || key || strings.en["error.generic"];
        return text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
    };
}

export const english = translator("en");
