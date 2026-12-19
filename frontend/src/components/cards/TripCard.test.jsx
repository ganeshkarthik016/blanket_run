// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "../../context/LanguageContext.jsx";
import { claimService } from "../../services/index.js";
import TripCard from "./TripCard.jsx";

vi.mock("../../hooks/useCountdown.js", () => ({ useCountdown: () => ({ left: 60000, text: "1:00" }) }));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));
vi.mock("../../services/index.js", () => ({
    claimService: {
        deliver: vi.fn(),
        pickup: vi.fn(),
        cancel: vi.fn(),
        resolve: vi.fn(),
    },
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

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

const deliveryClaim = {
    claimId: "claim-123456",
    qty: 8,
    status: "PICKED_UP",
    providerId: "provider-1",
    shelterId: "shelter-1",
    itemType: "blanket",
    category: "adult",
    pickedUpAt: "2026-01-01T10:00:00.000Z",
};

const renderDeliveryTrip = (onDelivered = vi.fn()) => render(
    <LanguageProvider>
        <TripCard
            claim={deliveryClaim}
            item={{ itemType: "blanket", category: "adult" }}
            places={{ "provider-1": { name: "North Point" }, "shelter-1": { name: "Harbor Shelter" } }}
            needsById={{}}
            onChange={vi.fn()}
            onDelivered={onDelivered}
        />
    </LanguageProvider>,
);

it("passes the delivered response and preserved item details to receipt state", async () => {
    const onDelivered = vi.fn();
    const delivered = {
        claimId: deliveryClaim.claimId,
        qty: 8,
        status: "DELIVERED",
        providerId: deliveryClaim.providerId,
        shelterId: deliveryClaim.shelterId,
        pickedUpAt: deliveryClaim.pickedUpAt,
        deliveredAt: "2026-01-01T10:12:00.000Z",
    };
    claimService.deliver.mockResolvedValue(delivered);
    renderDeliveryTrip(onDelivered);

    fireEvent.change(screen.getByLabelText("Handoff code"), { target: { value: "4821" } });
    fireEvent.click(screen.getByRole("button", { name: "Hand over" }));

    await waitFor(() => expect(onDelivered).toHaveBeenCalledWith({
        items: "8 adult blankets",
        place: "Harbor Shelter",
        claim: { ...deliveryClaim, ...delivered, itemType: "blanket", category: "adult" },
    }));
    expect(claimService.deliver).toHaveBeenCalledWith(deliveryClaim.claimId, "4821");
});

it("does not send a receipt after a failed delivery", async () => {
    const onDelivered = vi.fn();
    claimService.deliver.mockRejectedValue(new Error("invalid handoff code"));
    renderDeliveryTrip(onDelivered);

    fireEvent.change(screen.getByLabelText("Handoff code"), { target: { value: "0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Hand over" }));

    await waitFor(() => expect(claimService.deliver).toHaveBeenCalledWith(deliveryClaim.claimId, "0000"));
    expect(onDelivered).not.toHaveBeenCalled();
});
