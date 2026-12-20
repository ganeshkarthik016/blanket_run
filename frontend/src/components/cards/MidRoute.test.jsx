// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TripCard from "./TripCard.jsx";

const services = vi.hoisted(() => ({
    claimService: {
        rerouteOptions: vi.fn(),
        resolve: vi.fn(async () => ({})),
        returnItems: vi.fn(async () => ({})),
    },
}));
vi.mock("../../services/index.js", () => services);
vi.mock("../../hooks/useCountdown.js", () => ({ useCountdown: () => ({ left: 60000, text: "1:00" }) }));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const places = {
    p1: { userId: "p1", name: "Napier Town", lat: 0, lng: 0 },
    s1: { userId: "s1", name: "Hope Shelter", lat: 1, lng: 1 },
    s2: { userId: "s2", name: "St. Mary's", lat: 2, lng: 2 },
    s3: { userId: "s3", name: "Gorakhpur Rain Basera", lat: 3, lng: 3 },
};
const item = { itemType: "blanket", category: "adult" };
const base = { claimId: "c1", providerId: "p1", shelterId: "s1", needId: "n1", qty: 8 };

it("offers the nearest shelters that still need the extra, and reroutes to the one picked", async () => {
    services.claimService.rerouteOptions.mockResolvedValue([
        { needId: "n2", shelterId: "s2", km: 1.2, qtyOpen: 10 },
        { needId: "n3", shelterId: "s3", km: 3.4, qtyOpen: 5 },
    ]);
    const claim = { ...base, status: "PICKED_UP", pendingChange: { dropHere: 3, surplus: 5 } };
    render(<TripCard claim={claim} item={item} places={places} needsById={{}} onChange={() => {}} start={{ lat: 0.5, lng: 0.5 }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Take 5 to Gorakhpur Rain Basera · 3.4 km" }));
    await waitFor(() => expect(services.claimService.resolve).toHaveBeenCalledWith("c1", { choice: "reroute", targetNeedId: "n3" }));
    expect(services.claimService.rerouteOptions).toHaveBeenCalledWith("c1", { lat: 0.5, lng: 0.5 });
    expect(screen.getByRole("button", { name: "Bring 5 back to Napier Town" })).toBeTruthy();
});

it("says so when no other shelter needs them, leaving only the return", async () => {
    services.claimService.rerouteOptions.mockResolvedValue([]);
    render(<TripCard claim={{ ...base, status: "PICKED_UP", pendingChange: { dropHere: 0, surplus: 8 } }} item={item} places={places} needsById={{}} onChange={() => {}} />);
    await screen.findByText("No other shelter nearby needs these right now.");
    fireEvent.click(screen.getByRole("button", { name: "Bring 8 back to Napier Town" }));
    await waitFor(() => expect(services.claimService.resolve).toHaveBeenCalledWith("c1", { choice: "return" }));
});

it("finishes a return with the collection point's code", async () => {
    render(<TripCard claim={{ ...base, qty: 5, status: "RETURNING" }} item={item} places={places} needsById={{}} onChange={() => {}} />);
    const done = screen.getByRole("button", { name: "I returned 5" });
    expect(done.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Return code from Napier Town"), { target: { value: "7a7a77" } });
    fireEvent.click(done);
    await waitFor(() => expect(services.claimService.returnItems).toHaveBeenCalledWith("c1", "7777"));
});
