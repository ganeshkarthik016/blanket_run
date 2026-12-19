import { useLanguage } from "../../context/LanguageContext.jsx";
import AppShell from "../../components/layout/AppShell.jsx";
import ItemForm from "../../components/cards/ItemForm.jsx";
import BundleCard from "../../components/cards/BundleCard.jsx";
import { bundleService, boardService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";
import { usePlaces } from "../../hooks/usePlaces.js";
import { useToast } from "../../context/ToastContext.jsx";
import { itemLabel, errorText } from "../../utils/format.js";
import PageHeader from "../../components/ui/PageHeader.jsx";
import { Link } from "react-router-dom";

// Proves the hard part: every bundle's buckets still add up after all the races and changes
function StockCheck() {
    const { t } = useLanguage();
    const { data } = useLive(() => boardService.integrity(), { pollMs: 15000 });
    if (!data) return null;
    const ok = data.ok && !(data.mismatches?.length);

    return (
        <p className={`mt-6 rounded-lg px-4 py-3 text-sm ${ok ? "bg-moss/10 text-moss" : "bg-madder/10 text-madder"}`}>
            {data.totals && <span className="mb-2 block font-bold">{t("stock.totals", { delivered: data.totals.delivered, moving: data.totals.inTransit, available: data.totals.available })}</span>}
            <b>{ok ? t("stock.ok") : t("stock.error")}</b>{" "}
            {ok
                ? t("stock.audit", { count: data.bundles })
                : t("stock.broken", { broken: data.broken?.length || 0, mismatches: data.mismatches?.length || 0 })}
        </p>
    );
}

export default function ProviderHome() {
    const { t } = useLanguage();
    const toast = useToast();
    const places = usePlaces();
    const bundles = useLive(() => bundleService.mine());
    const list = bundles.data || [];
    const sum = field => list.reduce((total, bundle) => total + (bundle[field] ?? 0), 0);

    const add = async (body) => {
        try {
            await bundleService.create(body);
            toast(t("provider.added", { items: itemLabel(body, body.qty, t) }));
            bundles.reload();
            return true;
        } catch (error) {
            toast(errorText(error, t), "error");
            return false;
        }
    };

    return (
        <AppShell>
            <PageHeader eyebrow={t("common.provider")} title={t("provider.title")} description={t("provider.help")} action={<Link to="/location" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-white px-4 text-sm font-bold text-night ring-1 ring-line hover:bg-frost">{t("provider.edit")}</Link>} />
            <div className="grid gap-8 md:grid-cols-[1fr_20rem]">
                <section className="order-2 md:order-1">
                    <h2 className="font-display text-xl font-bold text-night">{t("provider.shelf")}</h2>
                    {bundles.data && (
                        <p className="mt-2 text-sm font-bold">
                            {t("stock.mine", { delivered: sum("delivered"), moving: sum("inTransit"), available: sum("available") })}
                        </p>
                    )}
                    <div className="mt-4 space-y-3">
                        {bundles.loading && <p className="text-muted">{t("common.loading")}</p>}
                        {bundles.error && <p role="alert" className="text-madder">{errorText(bundles.error, t)} <button className="underline" onClick={bundles.reload}>{t("common.retry")}</button></p>}
                        {!bundles.loading && !bundles.error && list.length === 0 && (
                            <p className="rounded-xl bg-white p-5 text-muted ring-1 ring-line">{t("provider.empty")}</p>
                        )}
                        {list.map((b) => (
                            <BundleCard key={b.bundleId} bundle={b} places={places} onChange={bundles.reload} />
                        ))}
                    </div>
                    <StockCheck />
                </section>

                <section className="order-1 md:order-2">
                    <h2 className="font-display text-xl font-bold text-night">{t("provider.add")}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{t("provider.ready")}</p>
                    <div className="mt-4">
                        <ItemForm submitText={t("provider.submit")} onSubmit={add} />
                    </div>
                </section>
            </div>
        </AppShell>
    );
}
