// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import SuggestionRow from "./SuggestionRow.jsx";

afterEach(cleanup);

const makeSuggestion = (bundle = {}, need = {}) => ({
    bundle: { bundleId: "bundle-1", providerId: "provider-1", ...bundle },
    need: {
        needId: "need-1", shelterId: "shelter-1", urgency: "HIGH", qtyOpen: 2,
        itemType: "blanket", category: "adult", ...need,
    },
    maxQty: 2,
    tripKm: 4,
    toDonorKm: 1,
    etaMin: 15,
});

const renderRow = (suggestion) => render(
    <SuggestionRow suggestion={suggestion} places={{}} selected={false} onSelect={() => {}} onClaim={() => {}} busy={false} />,
);

it("links from the collection point to the shelter when both coordinates are valid", () => {
    renderRow(makeSuggestion({ lat: 0, lng: 0 }, { lat: 12.4, lng: 77.6 }));
    const link = screen.getByRole("link", { name: "Navigate" });
    expect(link.getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=12.4,77.6&waypoints=0%2C0&travelmode=driving");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});

it.each([
    ["pickup latitude", { bundle: { lng: 77 }, need: { lat: 12, lng: 77 } }],
    ["shelter longitude", { bundle: { lat: 12, lng: 77 }, need: { lat: 12, lng: undefined } }],
    ["empty pickup coordinate", { bundle: { lat: "", lng: 77 }, need: { lat: 12, lng: 77 } }],
    ["non-finite shelter coordinate", { bundle: { lat: 12, lng: 77 }, need: { lat: 12, lng: Number.NaN } }],
])("hides Navigate when %s is invalid", (_name, { bundle, need }) => {
    renderRow(makeSuggestion(bundle, need));
    expect(screen.queryByRole("link", { name: "Navigate" })).toBeNull();
});
