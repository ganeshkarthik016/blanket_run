// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "../../context/LanguageContext.jsx";
import ReceiptCard, { ReceiptDialog } from "./ReceiptCard.jsx";

afterEach(cleanup);

const renderReceipt = (claim, item) => render(
    <LanguageProvider>
        <ReceiptCard
            claim={claim}
            item={item}
            places={{
                "provider-1": { name: "North Collection Point" },
                "shelter-1": { name: "Harbor Shelter" },
            }}
        />
    </LanguageProvider>,
);

it("formats delivery ID, item label, place names, and elapsed minutes", () => {
    renderReceipt({
        claimId: "claim-123456",
        qty: 8,
        itemType: "blanket",
        category: "adult",
        providerId: "provider-1",
        shelterId: "shelter-1",
        pickedUpAt: "2026-01-01T10:00:00.000Z",
        deliveredAt: "2026-01-01T10:12:00.000Z",
    });

    expect(screen.getByText("BR-123456")).toBeTruthy();
    expect(screen.getByText("✓")).toBeTruthy();
    expect(screen.getByText("8 adult blankets")).toBeTruthy();
    expect(screen.getByText("North Collection Point")).toBeTruthy();
    expect(screen.getByText("Harbor Shelter")).toBeTruthy();
    expect(screen.getByText("12 min")).toBeTruthy();
    expect(screen.getByText(/handed over with the shelter's code/)).toBeTruthy();
});

it("hides malformed optional fields without rendering undefined or NaN", () => {
    renderReceipt({
        claimId: null,
        qty: Number.NaN,
        providerId: "missing-provider",
        shelterId: "shelter-1",
        pickedUpAt: "not a date",
        deliveredAt: "2026-01-01T10:12:00.000Z",
    });

    expect(screen.getByRole("heading", { name: "Delivery verified" })).toBeTruthy();
    expect(screen.queryByText(/Delivery ID:/)).toBeNull();
    expect(screen.queryByText(/Items:/)).toBeNull();
    expect(screen.queryByText(/From:/)).toBeNull();
    expect(screen.queryByText(/Time on the road:/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null|NaN/);
});

it("closes the shared receipt dialog with Escape", () => {
    const onClose = vi.fn();
    render(
        <LanguageProvider>
            <ReceiptDialog claim={{ claimId: "claim-123456" }} places={{}} onClose={onClose} />
        </LanguageProvider>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
});
