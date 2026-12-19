// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import VolunteerHome from "./VolunteerHome.jsx";
import { useLive } from "../../hooks/useLive.js";

vi.mock("../../context/AuthContext.jsx", () => ({ useAuth: () => ({ user: { userId: "vol-1", role: "volunteer" } }) }));
vi.mock("../../context/ToastContext.jsx", () => ({ useToast: () => vi.fn() }));
vi.mock("../../hooks/useLive.js", () => ({ useLive: vi.fn() }));
vi.mock("../../hooks/usePlaces.js", () => ({ usePlaces: () => ({}), placeName: () => "Place" }));
vi.mock("../../hooks/useMyLocation.js", () => ({
    hasActiveDelivery: () => false,
    useMyLocation: () => ({ position: null, status: "off", retry: vi.fn() }),
}));
vi.mock("../../components/layout/AppShell.jsx", () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock("../../components/map/PlacesMap.jsx", () => ({ default: () => <div>Map</div> }));
vi.mock("../../components/cards/TripCard.jsx", () => ({ default: () => null }));
vi.mock("../../components/cards/SuggestionRow.jsx", () => ({ default: () => null }));
vi.mock("../../components/ui/PageHeader.jsx", () => ({ default: ({ title }) => <h1>{title}</h1> }));
vi.mock("../../services/index.js", () => ({ boardService: { get: vi.fn() }, claimService: { mine: vi.fn() } }));

beforeEach(() => {
    vi.clearAllMocks();
    useLive.mockReturnValue({ data: [], error: null, loading: false, reload: vi.fn() });
});

it("renders the volunteer page without reading position before initialization", () => {
    render(<VolunteerHome />);
    expect(screen.getByRole("heading", { name: "Find a nearby pickup" })).toBeTruthy();
});
