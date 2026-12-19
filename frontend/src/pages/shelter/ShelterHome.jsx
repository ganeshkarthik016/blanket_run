import { useLanguage } from "../../context/LanguageContext.jsx";
import AppShell from "../../components/layout/AppShell.jsx";
import ItemForm from "../../components/cards/ItemForm.jsx";
import NeedCard from "../../components/cards/NeedCard.jsx";
import { needService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import { usePlaces } from "../../hooks/usePlaces.js";
import { useToast } from "../../context/ToastContext.jsx";
import { itemLabel, errorText } from "../../utils/format.js";
import PageHeader from "../../components/ui/PageHeader.jsx";

export default function ShelterHome() {
    const { t } = useLanguage();
    const toast = useToast();
    const places = usePlaces();
    const needs = useLive(() => needService.mine(), { onlinePollMs: 30000 });

    const list = needs.data || [];
    const open = list.filter((n) => n.status === "OPEN" || n.status === "COVERED");
    const closed = list.filter((n) => n.status === "FULFILLED" || n.status === "CANCELLED").slice(0, 6);

    const post = async (body) => {
        try {
            await needService.create(body);
            toast(t("shelter.posted", { items: itemLabel(body, body.qty, t) }));
            needs.reload();
            return true;
        } catch (error) {
            toast(errorText(error, t), "error");
            return false;
        }
    };

    return (
        <AppShell>
            <PageHeader eyebrow={t("common.shelter")} title={t("shelter.title")} description={t("shelter.help")} />
            <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
                <section className="order-2 md:order-1">
                    <h2 className="font-display text-xl font-bold text-night">{t("shelter.open")}</h2>
                    <p className="mt-1 text-sm text-muted">{t("shelter.code")}</p>
                    <div className="mt-4 space-y-3">
                        {needs.loading && <p className="text-muted">{t("common.loading")}</p>}
                        {needs.error && <p role="alert" className="text-madder">{errorText(needs.error, t)} <button className="underline" onClick={needs.reload}>{t("common.retry")}</button></p>}
                        {!needs.loading && !needs.error && open.length === 0 && (
                            <p className="rounded-xl bg-white p-5 text-muted ring-1 ring-line">{t("shelter.empty")}</p>
                        )}
                        {open.map((n) => (
                            <NeedCard key={n.needId} need={n} places={places} onChange={needs.reload} />
                        ))}
                    </div>

                    {closed.length > 0 && (
                        <>
                            <h3 className="mt-8 text-lg font-bold">{t("shelter.done")}</h3>
                            <div className="mt-3 space-y-3">
                                {closed.map((n) => (
                                    <NeedCard key={n.needId} need={n} places={places} onChange={needs.reload} />
                                ))}
                            </div>
                        </>
                    )}
                </section>

                <section className="order-1 md:order-2">
                    <h2 className="font-display text-xl font-bold text-night">{t("shelter.post")}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{t("shelter.quantity")}</p>
                    <div className="mt-4">
                        <ItemForm withUrgency submitText={t("shelter.submit")} onSubmit={post} />
                    </div>
                </section>
            </div>
        </AppShell>
    );
}
