// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import VolunteerHome from "./VolunteerHome.jsx";
import { boardService, meService } from "../../services/index.js";
import { useLive } from "../../hooks/useLive.js";

const state = vi.hoisted(() => ({
    position: { lat: 12.97, lng: 77.59 },
    user: { userId: "vol-1", role: "volunteer", travelKm: null },
    suggestions: [],
    boardRequests: [],
}));

vi.mock("../../context/AuthContext.jsx", () => ({
    useAuth: () => ({
        user: state.user,
        setUser: (update) => { state.user = update(state.user); },
    }),
}));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));
vi.mock("../../hooks/useLive.js", () => ({ useLive: vi.fn() }));
vi.mock("../../hooks/usePlaces.js", () => ({ usePlaces: () => ({}), placeName: () => "Place" }));
vi.mock("../../hooks/useMyLocation.js", () => ({
    hasActiveDelivery: () => false,
    useMyLocation: () => ({ position: state.position, status: state.position ? "on" : "unavailable", retry: vi.fn() }),
}));
vi.mock("../../components/layout/AppShell.jsx", () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock("../../components/map/PlacesMap.jsx", () => ({ default: ({ points }) => <div data-testid="map-markers">{points.map(({ id }) => id).join(",")}</div> }));
vi.mock("../../components/cards/TripCard.jsx", () => ({ default: () => null }));
vi.mock("../../components/cards/SuggestionRow.jsx", () => ({
    default: ({ suggestion, selected }) => <li data-testid="suggestion" data-selected={selected}>{suggestion.bundle.bundleId}</li>,
}));
vi.mock("../../components/ui/PageHeader.jsx", () => ({ default: ({ title }) => <h1>{title}</h1> }));
vi.mock("../../services/index.js", () => ({
    boardService: { get: vi.fn() },
    claimService: { mine: vi.fn() },
    meService: { update: vi.fn() },
}));

beforeEach(() => {
    vi.clearAllMocks();
    state.position = { lat: 12.97, lng: 77.59 };
    state.user = { userId: "vol-1", role: "volunteer", travelKm: null };
    state.boardRequests = [];
    state.suggestions = suggestionsByDistance();
    boardService.get.mockImplementation((params = {}) => {
        state.boardRequests.push(params);
        const hasOrigin = Number.isFinite(params.lat) && Number.isFinite(params.lng);
        const maxKm = hasOrigin ? params.maxKm : undefined;
        const suggestions = maxKm
            ? state.suggestions.filter((suggestion) => suggestion.toDonorKm <= maxKm)
            : state.suggestions;
        return { suggestions, tooFar: state.suggestions.length - suggestions.length, bundles: [], needs: [] };
    });
    meService.update.mockImplementation(async ({ travelKm }) => ({ travelKm }));
    useLive.mockImplementation((fetcher, options) => ({
        data: options?.onlinePollMs ? [] : fetcher(),
        error: null,
        loading: false,
        reload: vi.fn(),
    }));
});

afterEach(cleanup);

const suggestionsByDistance = () => [1, 3, 8, 15, 30].map((km, index) => ({
    bundle: { bundleId: `bundle-${index + 1}`, lat: 12.97 + km / 111.195, lng: 77.59, providerId: `provider-${index}` },
    need: { needId: `need-${index}`, shelterId: `shelter-${index}`, lat: 12.97 + km / 110, lng: 77.59 + km / 110,
        urgency: "HIGH", qtyOpen: 1, itemType: "blanket", category: "adult" },
    maxQty: 1,
    tripKm: 100 - km,
    toDonorKm: km,
    etaMin: 5,
}));

const invalidSuggestion = {
    bundle: { bundleId: "invalid-bundle", lat: Number.NaN, lng: 77.59 },
    need: { needId: "invalid-need", shelterId: "shelter-invalid", lat: 12.98, lng: 77.6,
        urgency: "HIGH", qtyOpen: 1, itemType: "blanket", category: "adult" },
    maxQty: 1,
    tripKm: 1,
    toDonorKm: 0,
    etaMin: 5,
};

const assertCardsMatchMarkers = (count) => {
    expect(screen.getAllByTestId("suggestion")).toHaveLength(count);
    const markers = screen.getByTestId("map-markers").textContent;
    expect((markers.match(/\bb-\w+\b/g) || [])).toHaveLength(count);
    expect((markers.match(/\bn-\w+\b/g) || [])).toHaveLength(count);
};

const chooseDistance = async (rerender, group, label, km) => {
    await act(async () => {
        fireEvent.click(within(group).getByRole("button", { name: label }));
    });
    rerender(<VolunteerHome />);
    expect(meService.update).toHaveBeenLastCalledWith({ travelKm: km });
    expect(state.user.travelKm).toBe(km);
    expect(within(group).getByRole("button", { name: label }).getAttribute("aria-pressed")).toBe("true");
};

it("renders the volunteer page and its single persistent distance preference control", () => {
    render(<VolunteerHome />);
    expect(screen.getByRole("heading", { name: "Find a nearby pickup" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "How far will you go?" })).toBeTruthy();
});

it("sends each saved distance to the board and keeps cards and map markers synchronized", async () => {
    state.suggestions.push(invalidSuggestion);
    const { rerender } = render(<VolunteerHome />);
    const group = screen.getByRole("group", { name: "How far will you go?" });

    assertCardsMatchMarkers(5);
    for (const [label, km, count] of [["2 km", 2, 1], ["5 km", 5, 2], ["10 km", 10, 3], ["20 km", 20, 4], ["Any distance", null, 5]]) {
        await chooseDistance(rerender, group, label, km);
        expect(boardService.get).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 12.97, lng: 77.59 }));
        if (km === null) expect(state.boardRequests.at(-1)).not.toHaveProperty("maxKm");
        else expect(state.boardRequests.at(-1).maxKm).toBe(km);
        assertCardsMatchMarkers(count);
    }

    await chooseDistance(rerender, group, "2 km", 2);
    const widen = screen.getByRole("button", { name: "Show up to 5 km" });
    await act(async () => { fireEvent.click(widen); });
    rerender(<VolunteerHome />);
    expect(state.user.travelKm).toBe(5);
    expect(state.boardRequests.at(-1).maxKm).toBe(5);
    assertCardsMatchMarkers(2);
});

it("retains the preference without GPS but does not apply the backend radius until a location is available", () => {
    state.position = null;
    state.user.travelKm = 5;
    const { rerender } = render(<VolunteerHome />);
    const group = screen.getByRole("group", { name: "How far will you go?" });

    expect(within(group).getByRole("button", { name: "5 km" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Enable location to apply this preference to nearby pickups.")).toBeTruthy();
    expect(state.boardRequests.at(-1)).toEqual({ maxKm: 5 });
    assertCardsMatchMarkers(5);

    state.position = { lat: 12.97, lng: 77.59 };
    rerender(<VolunteerHome />);
    expect(state.boardRequests.at(-1)).toMatchObject({ lat: 12.97, lng: 77.59, maxKm: 5 });
    assertCardsMatchMarkers(2);
});

it("shows a useful empty state when the selected distance has no matching pickups", async () => {
    state.suggestions = suggestionsByDistance().map((suggestion) => ({ ...suggestion, toDonorKm: 3 }));
    const { rerender } = render(<VolunteerHome />);
    const group = screen.getByRole("group", { name: "How far will you go?" });
    await chooseDistance(rerender, group, "2 km", 2);
    expect(screen.getByText(/pickups are farther than 2 km/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show up to 5 km" })).toBeTruthy();
});
