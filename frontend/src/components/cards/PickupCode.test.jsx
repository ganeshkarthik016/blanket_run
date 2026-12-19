// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TripCard from "./TripCard.jsx";
import BundleCard from "./BundleCard.jsx";
import NeedCard from "./NeedCard.jsx";

const services = vi.hoisted(() => ({
    claimService: { pickup: vi.fn(async () => ({})), resetPickupCode: vi.fn(async () => ({})), notDelivered: vi.fn(async () => ({})) },
    bundleService: { claims: vi.fn(), history: vi.fn(async () => null) },
    needService: { claims: vi.fn() },
}));
vi.mock("../../services/index.js", () => services);
vi.mock("../../hooks/useCountdown.js", () => ({ useCountdown: () => ({ left: 60000, text: "1:00" }) }));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));
vi.mock("./LiveTrip.jsx", () => ({ default: () => null }));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const places = {
    p1: { userId: "p1", name: "Collection point", lat: 0, lng: 0 },
    s1: { userId: "s1", name: "Night shelter", lat: 1, lng: 1 },
};
const trip = (status, extra = {}) => ({ claimId: "c1", providerId: "p1", shelterId: "s1", qty: 3, status, claimExpiresAt: Date.now() + 60000, ...extra });
const item = { itemType: "blanket", category: "adult" };

it("asks the volunteer for the collection point's code before pickup and sends it", async () => {
    render(<TripCard claim={trip("CLAIMED")} item={item} places={places} needsById={{}} onChange={() => {}} />);
    const confirm = screen.getByRole("button", { name: "I picked up 3" });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Pickup code from the collection point"), { target: { value: "12a34" } });
    expect(screen.getByLabelText("Pickup code from the collection point").value).toBe("1234");
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(services.claimService.pickup).toHaveBeenCalledWith("c1", 3, "1234"));
});

it("warns the volunteer when a trip is overdue", () => {
    render(<TripCard claim={trip("PICKED_UP", { overdue: true })} item={item} places={places} needsById={{}} onChange={() => {}} />);
    expect(screen.getByRole("status").textContent).toMatch(/Overdue/);
});

it("shows the collection point the pickup code, and a new-code button once it is locked", async () => {
    services.bundleService.claims.mockResolvedValueOnce([trip("CLAIMED", { pickupCode: "4821" })]);
    const bundle = { bundleId: "b1", itemType: "blanket", category: "adult", total: 3, available: 0, reserved: 3, inTransit: 0, delivered: 0, adjusted: 0 };
    const { unmount } = render(<BundleCard bundle={bundle} places={places} onChange={() => {}} />);
    await screen.findByText("4821");
    unmount();

    services.bundleService.claims.mockResolvedValueOnce([trip("CLAIMED", { pickupLocked: true })]);
    render(<BundleCard bundle={bundle} places={places} onChange={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Generate a new code" }));
    await waitFor(() => expect(services.claimService.resetPickupCode).toHaveBeenCalledWith("c1"));
});

it("lets the shelter report an overdue trip only after confirming", async () => {
    services.needService.claims.mockResolvedValue([trip("PICKED_UP", { overdue: true })]);
    const need = { needId: "n1", shelterId: "s1", itemType: "blanket", category: "adult", urgency: "HIGH", status: "COVERED", qtyNeeded: 3, qtyCommitted: 3, qtyDelivered: 0, qtyOpen: 0, handoffCode: "1111" };
    render(<NeedCard need={need} places={places} onChange={() => {}} />);
    const report = await screen.findByRole("button", { name: "Report not delivered" });
    expect(screen.getByText("Overdue")).toBeTruthy();
    vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    fireEvent.click(report);
    expect(services.claimService.notDelivered).not.toHaveBeenCalled();
    vi.spyOn(window, "confirm").mockReturnValueOnce(true);
    fireEvent.click(report);
    await waitFor(() => expect(services.claimService.notDelivered).toHaveBeenCalledWith("c1"));
});
