import { useLanguage } from "../../context/LanguageContext.jsx";
import { useState } from "react";
import Button from "../ui/Button.jsx";
import Stepper from "../ui/Stepper.jsx";
import { Field, Select } from "../ui/Field.jsx";

const ITEMS = [
    ["blanket", "item.blankets"],
    ["jacket", "item.jackets"],
];
const CATEGORIES = [
    ["adult", "item.adult"],
    ["kids", "item.kids"],
];
const URGENCIES = [
    ["URGENT", "item.tonight"],
    ["HIGH", "item.soon"],
    ["LOW", "item.week"],
];

// Shared by "Post a need" (withUrgency) and "Add stock"
export default function ItemForm({ withUrgency = false, submitText, onSubmit }) {
    const { t } = useLanguage();
    const [form, setForm] = useState({ itemType: "blanket", category: "adult", qty: 10, urgency: "HIGH" });
    const [busy, setBusy] = useState(false);
    const set = (key) => (value) => setForm({ ...form, [key]: value });

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        const { urgency, ...rest } = form;
        const ok = await onSubmit(withUrgency ? form : rest);
        setBusy(false);
        if (ok) setForm({ ...form, qty: 10 });
    };

    return (
        <form onSubmit={submit} className="grid gap-4 rounded-xl bg-white p-4 ring-1 ring-line sm:grid-cols-2">
            <Field label={t("item.type")}>
                <Select value={form.itemType} onChange={set("itemType")} options={ITEMS.map(([value, key]) => [value, t(key)])} />
            </Field>
            <Field label={t("item.size")}>
                <Select value={form.category} onChange={set("category")} options={CATEGORIES.map(([value, key]) => [value, t(key)])} />
            </Field>
            <Field label={t("item.quantity")}>
                <Stepper value={form.qty} onChange={set("qty")} min={1} max={10000} label={t("item.quantity")} />
            </Field>
            {withUrgency && (
                <Field label={t("item.when")}>
                    <Select value={form.urgency} onChange={set("urgency")} options={URGENCIES.map(([value, key]) => [value, t(key)])} />
                </Field>
            )}
            <Button type="submit" tone="warm" busy={busy} className="sm:col-span-2">
                {submitText}
            </Button>
        </form>
    );
}
