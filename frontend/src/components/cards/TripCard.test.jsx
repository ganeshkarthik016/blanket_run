// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import TripCard from "./TripCard.jsx";

vi.mock("../../hooks/useCountdown.js", () => ({ useCountdown: () => ({ left: 60000, text: "1:00" }) }));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));
vi.mock("../../services/index.js", () => ({ claimService: {} }));

afterEach(cleanup);

const places = {
    "provider-1": { userId: "provider-1", name: "Collection point", lat: 0, lng: 0 },
    "shelter-1": { userId: "shelter-1", name: "Shelter", lat: "12.4", lng: "77.6" },
};

const makeClaim = (status, overrides = {}) => ({
    claimId: "claim-1", providerId: "provider-1", shelterId: "shelter-1", qty: 1,
    status, claimExpiresAt: Date.now() + 60000, ...overrides,
});

const navigateHref = () => screen.getByRole("link", { name: "Navigate" }).getAttribute("href");
const renderTrip = (status, placeRows = places) => render(
    <TripCard
        claim={makeClaim(status)}
        item={{ itemType: "blanket", category: "adult" }}
        places={placeRows}
        needsById={{}}
        onChange={() => {}}
    />,
);

it("routes a CLAIMED trip from collection point to shelter", () => {
    renderTrip("CLAIMED");
    expect(navigateHref()).toBe("https://www.google.com/maps/dir/?api=1&destination=12.4,77.6&waypoints=0%2C0&travelmode=driving");
});

it("routes a PICKED_UP trip to the shelter only", () => {
    renderTrip("PICKED_UP");
    expect(navigateHref()).toBe("https://www.google.com/maps/dir/?api=1&destination=12.4,77.6&travelmode=driving");
});

it("routes a RETURNING trip to the collection point only", () => {
    renderTrip("RETURNING");
    expect(navigateHref()).toBe("https://www.google.com/maps/dir/?api=1&destination=0,0&travelmode=driving");
});

it.each([
    ["CLAIMED", { "shelter-1": places["shelter-1"] }],
    ["CLAIMED", { ...places, "shelter-1": { ...places["shelter-1"], lat: null } }],
    ["PICKED_UP", { ...places, "shelter-1": { ...places["shelter-1"], lng: "" } }],
    ["RETURNING", { "provider-1": { ...places["provider-1"], lng: undefined } }],
])("hides Navigate for %s when a required place coordinate is missing or invalid", (status, placeRows) => {
    renderTrip(status, placeRows);
    expect(screen.queryByRole("link", { name: "Navigate" })).toBeNull();
});
